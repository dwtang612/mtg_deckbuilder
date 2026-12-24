"""Friends: requests by exact username, friends, blocks, and a friend's collection. Signed in only.

Players are named by username in both directions: no route takes or returns a user ID or an email
address, and there is no list of players to browse. Every change answers with your new lists.

A blocked player is never told. Their requests look sent and simply go unanswered.
"""

from __future__ import annotations

from typing import Annotated, Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from app.api.account import CurrentUser
from app.api.inventory import Listing
from app.api.limits import free_rate_limit, require_https
from app.db import get_pool
from app.services import inventory as inv

MAX_WAITING = 50  # unanswered requests of one player, so nobody can write to everybody

router = APIRouter(
    prefix="/api/friends",
    tags=["friends"],
    dependencies=[Depends(require_https), Depends(free_rate_limit)],
)


USERNAME = r"^[A-Za-z0-9_]{3,20}$"


class PlayerRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: Annotated[str, Field(pattern=USERNAME)]


def _lists(conn: psycopg.Connection, me: UUID) -> dict[str, list[dict[str, Any]]]:
    rows = conn.execute(
        """
        SELECT CASE WHEN f.accepted_at IS NOT NULL THEN 'friends'
                    WHEN f.addressee = %(me)s THEN 'received' ELSE 'sent' END AS list,
               p.username, (coalesce(f.accepted_at, f.created_at) AT TIME ZONE 'UTC')::date AS since
        FROM friendships f
        JOIN players p ON p.user_id = CASE WHEN f.addressee = %(me)s THEN f.requester
                                           ELSE f.addressee END
        WHERE %(me)s IN (f.requester, f.addressee)
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker = %(me)s AND b.blocked = p.user_id)
        UNION ALL
        SELECT 'blocked', p.username, (b.created_at AT TIME ZONE 'UTC')::date
        FROM blocks b JOIN players p ON p.user_id = b.blocked WHERE b.blocker = %(me)s
        ORDER BY 2
        """,
        {"me": me},
    ).fetchall()
    lists: dict[str, list[dict[str, Any]]] = {
        name: [] for name in ("friends", "received", "sent", "blocked")
    }
    for row in rows:
        lists[row["list"]].append({"username": row["username"], "since": row["since"]})
    return lists


def _find(conn: psycopg.Connection, me: UUID, username: str) -> dict[str, UUID]:
    """The two players, as query arguments. Holds the pair until the change is saved, so that two
    clicks at once (a request and a block, say) happen one after the other."""
    row = conn.execute(
        "SELECT user_id FROM players WHERE lower(username) = lower(%s)", (username,)
    ).fetchone()
    if row is None:
        raise HTTPException(404, "No player has that username. Check the spelling.")
    if row["user_id"] == me:
        raise HTTPException(409, "That is your own username.")
    pair = " ".join(sorted((str(me), str(row["user_id"]))))
    conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (pair,))
    return {"me": me, "them": row["user_id"]}


def _blocked(conn: psycopg.Connection, blocker: UUID, blocked: UUID) -> bool:
    return bool(
        conn.execute(
            "SELECT 1 FROM blocks WHERE blocker = %s AND blocked = %s", (blocker, blocked)
        ).fetchone()
    )


@router.get("")
def friends(user: CurrentUser) -> dict[str, Any]:
    """Your friends, the requests you received and sent, and the players you blocked."""
    with get_pool().connection() as conn:
        return _lists(conn, user.id)


@router.get("/collection")
def friend_collection(
    username: Annotated[str, Query(pattern=USERNAME)], user: CurrentUser, listing: Listing
) -> dict[str, Any]:
    """A friend's cards and today's prices, searched, filtered and sorted like your own collection.
    What they paid, their gains and their history are never in the answer, and cannot be sorted by.

    404 for anyone who is not your friend now, in the same words whether they never were, ended it,
    blocked you, or do not exist."""
    with get_pool().connection() as conn:
        friend = conn.execute(
            """
            SELECT p.user_id, p.username
            FROM players p
            JOIN friendships f ON (f.requester, f.addressee)
                 IN ((%(me)s, p.user_id), (p.user_id, %(me)s))
            WHERE lower(p.username) = lower(%(username)s) AND f.accepted_at IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker, b.blocked)
                              IN ((%(me)s, p.user_id), (p.user_id, %(me)s)))
            """,
            {"me": user.id, "username": username},
        ).fetchone()
        if friend is None:
            raise HTTPException(404, "You are not friends with this player.")
        try:
            shared = inv.shared_collection(conn, friend["user_id"], **listing)
        except inv.InventoryError as exc:
            raise HTTPException(exc.status, exc.message) from None
    return {"username": friend["username"], **shared}


@router.post("/request")
def send_request(body: PlayerRequest, user: CurrentUser) -> dict[str, Any]:
    """Ask a player to be friends. If they have already asked you, this accepts. Asking again
    changes nothing."""
    with get_pool().connection() as conn:
        if not conn.execute("SELECT 1 FROM players WHERE user_id = %s", (user.id,)).fetchone():
            raise HTTPException(409, "Choose a username first.")
        # One request at a time per player, so the count below cannot be outrun.
        conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 1))", (str(user.id),))
        pair = _find(conn, user.id, body.username)
        if _blocked(conn, pair["me"], pair["them"]):
            raise HTTPException(409, "You blocked this player. Unblock them first.")
        accepted = conn.execute(
            "UPDATE friendships SET accepted_at = now()"
            " WHERE requester = %(them)s AND addressee = %(me)s AND accepted_at IS NULL",
            pair,
        ).rowcount
        if not accepted:
            waiting = conn.execute(
                "SELECT count(*) AS n FROM friendships"
                " WHERE requester = %(me)s AND addressee <> %(them)s AND accepted_at IS NULL",
                pair,
            ).fetchone()["n"]
            if waiting >= MAX_WAITING:
                raise HTTPException(
                    409, f"You have {MAX_WAITING} unanswered requests. Cancel some first."
                )
            conn.execute(
                "INSERT INTO friendships (requester, addressee) VALUES (%(me)s, %(them)s)"
                " ON CONFLICT DO NOTHING",
                pair,
            )
        return _lists(conn, user.id)


@router.post("/accept")
def accept(body: PlayerRequest, user: CurrentUser) -> dict[str, Any]:
    """Accept a request you received. 404 if it was taken back."""
    with get_pool().connection() as conn:
        pair = _find(conn, user.id, body.username)
        found = conn.execute(
            "UPDATE friendships SET accepted_at = coalesce(accepted_at, now())"
            " WHERE requester = %(them)s AND addressee = %(me)s",
            pair,
        ).rowcount
        if not found or _blocked(conn, pair["me"], pair["them"]):
            raise HTTPException(404, "That request is no longer there.")
        return _lists(conn, user.id)


@router.post("/remove")
def remove(body: PlayerRequest, user: CurrentUser) -> dict[str, Any]:
    """Remove a friend, decline a request, or take back your own. They are not told."""
    with get_pool().connection() as conn:
        pair = _find(conn, user.id, body.username)
        conn.execute(
            "DELETE FROM friendships WHERE (requester, addressee)"
            " IN ((%(me)s, %(them)s), (%(them)s, %(me)s))",
            pair,
        )
        return _lists(conn, user.id)


@router.post("/block")
def block(body: PlayerRequest, user: CurrentUser) -> dict[str, Any]:
    """Block a player: you stop being friends, and their requests no longer reach you. They are
    not told. A request of theirs stays on their own list, as if you had not answered."""
    with get_pool().connection() as conn:
        pair = _find(conn, user.id, body.username)
        conn.execute(
            "DELETE FROM friendships WHERE (requester = %(me)s AND addressee = %(them)s)"
            " OR (requester = %(them)s AND addressee = %(me)s AND accepted_at IS NOT NULL)",
            pair,
        )
        conn.execute(
            "INSERT INTO blocks (blocker, blocked) VALUES (%(me)s, %(them)s)"
            " ON CONFLICT DO NOTHING",
            pair,
        )
        return _lists(conn, user.id)


@router.post("/unblock")
def unblock(body: PlayerRequest, user: CurrentUser) -> dict[str, Any]:
    """Unblock a player. You are not friends again until one of you asks and the other accepts."""
    with get_pool().connection() as conn:
        pair = _find(conn, user.id, body.username)
        conn.execute("DELETE FROM blocks WHERE blocker = %(me)s AND blocked = %(them)s", pair)
        return _lists(conn, user.id)
