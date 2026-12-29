"""Friends: requests by exact username, friends, blocks, and a friend's collection. Signed in only.

Players are named by username in both directions: no route takes or returns a user ID or an email
address, and there is no list of players to browse. Every change answers with your new lists.

A blocked player is never told. Their requests look sent and simply go unanswered.
"""

from __future__ import annotations

from dataclasses import replace
from typing import Annotated, Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from app.api.account import CurrentUser
from app.api.cards import PART
from app.api.inventory import Listing
from app.api.limits import free_rate_limit, require_https
from app.db import get_pool
from app.services import inventory as inv
from app.services import trades
from app.services.friendship import find_friend, lock_pair
from app.services.suggestions import suggest_names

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


class PrivacyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    private: StrictBool


def _lists(conn: psycopg.Connection, me: UUID) -> dict[str, Any]:
    """The four lists, and whether your own collection is private. Only of a friend is it said that
    theirs is: somebody who merely asked, or was blocked, learns nothing."""
    rows = conn.execute(
        """
        SELECT CASE WHEN f.accepted_at IS NOT NULL THEN 'friends'
                    WHEN f.addressee = %(me)s THEN 'received' ELSE 'sent' END AS list,
               p.username,
               (coalesce(f.accepted_at, f.created_at) AT TIME ZONE 'UTC')::date AS since,
               p.collection_private AS private
        FROM friendships f
        JOIN players p ON p.user_id = CASE WHEN f.addressee = %(me)s THEN f.requester
                                           ELSE f.addressee END
        WHERE %(me)s IN (f.requester, f.addressee)
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker = %(me)s AND b.blocked = p.user_id)
        UNION ALL
        SELECT 'blocked', p.username, (b.created_at AT TIME ZONE 'UTC')::date, NULL
        FROM blocks b JOIN players p ON p.user_id = b.blocked WHERE b.blocker = %(me)s
        ORDER BY 2
        """,
        {"me": me},
    ).fetchall()
    lists: dict[str, Any] = {name: [] for name in ("friends", "received", "sent", "blocked")}
    for row in rows:
        person = {"username": row["username"], "since": row["since"]}
        if row["list"] == "friends":
            person["private"] = row["private"]
        lists[row["list"]].append(person)
    mine = conn.execute(
        "SELECT collection_private FROM players WHERE user_id = %s", (me,)
    ).fetchone()
    return lists | {"collection_private": bool(mine and mine["collection_private"])}


def _find(conn: psycopg.Connection, me: UUID, username: str) -> dict[str, UUID]:
    """The two players, as query arguments, held until the change is saved (`lock_pair`)."""
    row = conn.execute(
        "SELECT user_id FROM players WHERE lower(username) = lower(%s)", (username,)
    ).fetchone()
    if row is None:
        raise HTTPException(404, "No player has that username. Check the spelling.")
    if row["user_id"] == me:
        raise HTTPException(409, "That is your own username.")
    lock_pair(conn, me, row["user_id"])
    return {"me": me, "them": row["user_id"]}


def _blocked(conn: psycopg.Connection, blocker: UUID, blocked: UUID) -> bool:
    return bool(
        conn.execute(
            "SELECT 1 FROM blocks WHERE blocker = %s AND blocked = %s", (blocker, blocked)
        ).fetchone()
    )


def _open_friend(conn: psycopg.Connection, me: UUID, username: str) -> dict[str, Any]:
    """The friend whose collection `me` may look at now; anyone else is refused."""
    friend = find_friend(conn, me, username)
    if friend["collection_private"]:
        raise HTTPException(403, f"{friend['username']} keeps their collection private.")
    return friend


@router.get("")
def friends(user: CurrentUser) -> dict[str, Any]:
    """Your friends (and whose collection is private), the requests you received and sent, the
    players you blocked, and whether your own collection is private."""
    with get_pool().connection() as conn:
        return _lists(conn, user.id)


@router.get("/collection")
def friend_collection(
    username: Annotated[str, Query(pattern=USERNAME)],
    user: CurrentUser,
    listing: Listing,
    missing: Annotated[bool, Query(description="only cards you do not own yourself")] = False,
) -> dict[str, Any]:
    """A friend's cards and today's prices, searched, filtered and sorted like your own collection.
    What they paid, their gains and their history are never in the answer, and cannot be sorted by.

    404 for anyone who is not your friend now, in the same words whether they never were, ended it,
    blocked you, or do not exist. 403 for a friend who keeps their collection private."""
    if missing:
        listing["filters"] = replace(listing["filters"], missing_for=user.id)
    with get_pool().connection() as conn:
        try:
            friend = _open_friend(conn, user.id, username)
            shared = inv.shared_collection(conn, friend["user_id"], **listing)
        except inv.InventoryError as exc:
            raise HTTPException(exc.status, exc.message) from None
    return {"username": friend["username"], **shared}


@router.get("/collection/names")
def friend_names(
    username: Annotated[str, Query(pattern=USERNAME)], user: CurrentUser, q: PART
) -> dict[str, Any]:
    """Up to 8 names of cards a friend owns, to offer while typing. Refused exactly as their
    collection is."""
    with get_pool().connection() as conn:
        try:
            return {
                "names": suggest_names(conn, q, _open_friend(conn, user.id, username)["user_id"])
            }
        except inv.InventoryError as exc:
            raise HTTPException(exc.status, exc.message) from None


@router.post("/privacy")
def set_privacy(body: PrivacyRequest, user: CurrentUser) -> dict[str, Any]:
    """Close your collection to your friends, or open it again. You stay friends, they see that it
    is private, and you can still see theirs."""
    with get_pool().connection() as conn:
        saved = conn.execute(
            "UPDATE players SET collection_private = %s WHERE user_id = %s", (body.private, user.id)
        ).rowcount
        if not saved:
            raise HTTPException(409, "Choose a username first.")
        return _lists(conn, user.id)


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
    """Remove a friend, decline a request, or take back your own. They are not told. Open trades
    between you are called off."""
    with get_pool().connection() as conn:
        pair = _find(conn, user.id, body.username)
        conn.execute(
            "DELETE FROM friendships WHERE (requester, addressee)"
            " IN ((%(me)s, %(them)s), (%(them)s, %(me)s))",
            pair,
        )
        trades.end_all(conn, pair["me"], pair["them"])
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
        trades.end_all(conn, pair["me"], pair["them"])
        return _lists(conn, user.id)


@router.post("/unblock")
def unblock(body: PlayerRequest, user: CurrentUser) -> dict[str, Any]:
    """Unblock a player. You are not friends again until one of you asks and the other accepts."""
    with get_pool().connection() as conn:
        pair = _find(conn, user.id, body.username)
        conn.execute("DELETE FROM blocks WHERE blocker = %(me)s AND blocked = %(them)s", pair)
        return _lists(conn, user.id)
