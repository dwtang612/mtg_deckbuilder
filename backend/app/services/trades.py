"""Trades between friends: cards of both collections, side by side at today's prices.

Accepting an offer sets its cards aside, so that no copy is promised twice. Once both players say
they have met and traded, `swap` changes both collections. The site never moves money.

Every function takes the signed-in player first (`me`), and every query finds only trades of theirs
with someone who is their friend at that moment. "Give" and "get" are always as `me` sees it.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Any
from uuid import UUID

import psycopg

from app.services.friendship import find_friend, friends_now, lock_pair
from app.services.inventory import CopyKey, InventoryError, first_images, price_of
from app.services.swap import lock_collections, swap

OPEN_FOR = "14 days"  # an offer nobody answers or changes expires after this
MAX_OPEN = 50  # unanswered offers of one player
KEEP_ENDED = 100  # finished trades kept per pair of players, the ones that took place first

GONE = "That offer is not there any more."
TO_SPARE = " that are not set aside for another trade"


@dataclass(frozen=True, slots=True)
class Offer:
    give: Sequence[tuple[CopyKey, int]]
    get: Sequence[tuple[CopyKey, int]]
    cash_usd: Decimal  # noted for the two players; the site never moves money
    cash_from_me: bool


_STATUS = "CASE WHEN t.status = 'open' AND t.expires_at <= now() THEN 'expired' ELSE t.status END"
_MINE = f"""
    SELECT t.id, t.starter = %(me)s AS started, t.starter_turn = (t.starter = %(me)s) AS my_turn,
           {_STATUS} AS status, t.revision, t.cash_usd,
           t.cash_from_starter = (t.starter = %(me)s) AS cash_from_me, p.user_id AS them,
           p.username, p.collection_private, t.updated_at,
           CASE WHEN t.starter = %(me)s THEN t.starter_confirmed ELSE t.other_confirmed END
               AS i_confirmed,
           CASE WHEN t.starter = %(me)s THEN t.other_confirmed ELSE t.starter_confirmed END
               AS they_confirmed,
           (t.updated_at AT TIME ZONE 'UTC')::date AS updated_on,
           (t.expires_at AT TIME ZONE 'UTC')::date AS expires_on
    FROM trades t
    JOIN players p ON p.user_id = CASE WHEN t.starter = %(me)s THEN t.other ELSE t.starter END
    WHERE %(me)s IN (t.starter, t.other) AND {friends_now("t.starter", "t.other")}
"""
# An offer to answer, or a trade the other player says took place and I have not.
_FOR_ME = (
    "(status = 'open' AND my_turn OR status = 'accepted' AND they_confirmed AND NOT i_confirmed)"
)


def list_trades(conn: psycopg.Connection, me: UUID) -> list[dict[str, Any]]:
    """Every trade with today's friends: those that wait for me first, then the newest."""
    rows = conn.execute(
        f"SELECT * FROM ({_MINE}) AS mine"
        f" ORDER BY {_FOR_ME} DESC, status = 'open' DESC, status = 'accepted' DESC,"
        " updated_at DESC, id"
        " LIMIT 200",
        {"me": me},
    ).fetchall()
    items = _items(conn, [r["id"] for r in rows])
    return [_shape(r, items.get(r["id"], [])) for r in rows]


def waiting(conn: psycopg.Connection, me: UUID) -> int:
    """How many offers and agreed trades await my answer."""
    return conn.execute(
        f"SELECT count(*) AS n FROM ({_MINE}) AS mine WHERE {_FOR_ME}",
        {"me": me},
    ).fetchone()["n"]


def send(conn: psycopg.Connection, me: UUID, username: str, offer: Offer) -> dict[str, Any]:
    """Offer a trade to a friend."""
    # One new offer at a time per player, so the count below cannot be outrun.
    conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 1))", (str(me),))
    lock_pair(conn, me, find_friend(conn, me, username)["user_id"])
    friend = find_friend(conn, me, username)  # again: it may have ended while we waited
    unanswered = conn.execute(
        f"SELECT count(*) AS n FROM ({_MINE}) AS mine WHERE status = 'open' AND NOT my_turn",
        {"me": me},
    ).fetchone()["n"]
    if unanswered >= MAX_OPEN:
        raise InventoryError(409, f"You have {MAX_OPEN} unanswered offers. Cancel some first.")
    _check(conn, me, friend["user_id"], friend, offer, offered=[])
    conn.execute(
        f"""
        DELETE FROM trades WHERE id IN (
            SELECT t.id FROM trades t
            WHERE (t.starter, t.other) IN ((%(me)s, %(them)s), (%(them)s, %(me)s))
              AND {_STATUS} NOT IN ('open', 'accepted')
            ORDER BY t.status = 'done' DESC, t.updated_at DESC, t.id OFFSET %(keep)s)
        """,
        {"me": me, "them": friend["user_id"], "keep": KEEP_ENDED - 1},
    )
    trade = conn.execute(
        "INSERT INTO trades (starter, other, cash_usd, cash_from_starter, expires_at)"
        " VALUES (%s, %s, %s, %s, now() + %s::interval) RETURNING id",
        (me, friend["user_id"], offer.cash_usd, offer.cash_from_me, OPEN_FOR),
    ).fetchone()["id"]
    _write_items(conn, trade, True, offer)
    return _load(conn, me, trade)[1]


def change(
    conn: psycopg.Connection, me: UUID, trade: UUID, revision: int, offer: Offer
) -> dict[str, Any]:
    """Rewrite an open offer, mine or theirs. Then it is their turn to answer."""
    row, shown = _open(conn, me, trade, revision)
    _check(conn, me, row["them"], row, offer, offered=shown["get"])
    conn.execute(
        "UPDATE trades SET starter_turn = %s, revision = revision + 1, cash_usd = %s,"
        " cash_from_starter = %s, updated_at = now(), expires_at = now() + %s::interval"
        " WHERE id = %s",
        (not row["started"], offer.cash_usd, offer.cash_from_me == row["started"], OPEN_FOR, trade),
    )
    conn.execute("DELETE FROM trade_items WHERE trade_id = %s", (trade,))
    _write_items(conn, trade, row["started"], offer)
    return _load(conn, me, trade)[1]


def accept(conn: psycopg.Connection, me: UUID, trade: UUID, revision: int) -> dict[str, Any]:
    """Accept an offer that awaits my answer, exactly as I saw it, if both still have the cards.
    From then on they are set aside for it."""
    # One acceptance at a time per collection, or two could set aside the same copy.
    lock_collections(conn, me, _open(conn, me, trade, revision)[0]["them"])
    row, shown = _open(conn, me, trade, revision)
    if not row["my_turn"]:
        raise InventoryError(409, "It is their turn to answer this offer.")
    for whose, items in (
        ("You no longer have", "give"),
        (f"{row['username']} no longer has", "get"),
    ):
        for item in shown[items]:
            if not item["available"]:
                raise InventoryError(409, f"{whose} enough copies of {item['name']}{TO_SPARE}.")
    conn.execute(
        "UPDATE trades SET status = 'accepted', updated_at = now() WHERE id = %s", (trade,)
    )
    return _load(conn, me, trade)[1]


def confirm(conn: psycopg.Connection, me: UUID, trade: UUID, revision: int) -> dict[str, Any]:
    """Say that an agreed trade has taken place. When the other player has said so too, the cards
    change collections, all of them or none. Saying it twice changes nothing more."""
    row, _ = _load(conn, me, trade, lock=True)
    if row["status"] == "open":
        raise InventoryError(409, "This offer has not been accepted yet.")
    if row["revision"] != revision:
        raise InventoryError(409, "This offer has changed since you opened it. Look at it again.")
    if row["i_confirmed"] and row["status"] in ("accepted", "done"):
        return _load(conn, me, trade)[1]
    if row["status"] != "accepted":
        raise InventoryError(409, "This trade is already closed.")
    column = "starter_confirmed" if row["started"] else "other_confirmed"
    conn.execute(f"UPDATE trades SET {column} = true WHERE id = %s", (trade,))
    if row["they_confirmed"]:
        name = conn.execute("SELECT username FROM players WHERE user_id = %s", (me,)).fetchone()
        us = [(me, name["username"]), (row["them"], row["username"])]
        cash = row["cash_usd"] if row["cash_from_me"] == row["started"] else -row["cash_usd"]
        swap(conn, trade, *(us if row["started"] else reversed(us)), cash)
        conn.execute(
            "UPDATE trades SET status = 'done', updated_at = now() WHERE id = %s", (trade,)
        )
    return _load(conn, me, trade)[1]


def end(conn: psycopg.Connection, me: UUID, trade: UUID) -> dict[str, Any]:
    """Decline their offer, take back mine, or call off a trade that was accepted."""
    row, _ = _load(conn, me, trade, lock=True)
    if row["status"] not in ("open", "accepted"):
        raise InventoryError(409, "This offer is already closed.")
    status = "declined" if row["status"] == "open" and row["my_turn"] else "canceled"
    conn.execute("UPDATE trades SET status = %s, updated_at = now() WHERE id = %s", (status, trade))
    return _load(conn, me, trade)[1]


def end_all(conn: psycopg.Connection, a: UUID, b: UUID) -> None:
    """Two players stop being friends: what is open between them must not come back to life if they
    are friends again later. Call with the pair locked."""
    conn.execute(
        "UPDATE trades SET status = 'canceled', updated_at = now()"
        " WHERE (starter, other) IN ((%(a)s, %(b)s), (%(b)s, %(a)s))"
        " AND status IN ('open', 'accepted')",
        {"a": a, "b": b},
    )


# ------------------------------------------------------------------------------------------


def _set_aside(owner: str, entry: str) -> str:
    """SQL: how many copies like `entry` its owner has promised in agreed trades. Both are names of
    ours, never input."""
    return f"""
        (SELECT coalesce(sum(a.quantity), 0)
         FROM trade_items a JOIN trades b ON b.id = a.trade_id
         WHERE a.scryfall_id = {entry}.scryfall_id AND a.finish = {entry}.finish
           AND a.condition = {entry}.condition AND a.language = {entry}.language
           AND b.status = 'accepted'
           AND {owner} = CASE WHEN a.from_starter THEN b.starter ELSE b.other END)
    """


def _load(
    conn: psycopg.Connection, me: UUID, trade: UUID, lock: bool = False
) -> tuple[dict[str, Any], dict[str, Any]]:
    """One trade of mine, as stored and as shown. 404 in the same words whether it never was, is
    someone else's, or is with a player who is no longer a friend."""
    query, values = f"{_MINE} AND t.id = %(trade)s", {"me": me, "trade": trade}
    row = conn.execute(query, values).fetchone()
    if row and lock:
        lock_pair(conn, me, row["them"])
        row = conn.execute(query, values).fetchone()  # it may have changed while we waited
    if row is None:
        raise InventoryError(404, GONE)
    return row, _shape(row, _items(conn, [trade]).get(trade, []))


def _open(
    conn: psycopg.Connection, me: UUID, trade: UUID, revision: int
) -> tuple[dict[str, Any], dict[str, Any]]:
    row, shown = _load(conn, me, trade, lock=True)
    if row["status"] != "open":
        raise InventoryError(409, "This offer is already closed.")
    if row["revision"] != revision:
        raise InventoryError(409, "This offer has changed since you opened it. Look at it again.")
    return row, shown


def _check(
    conn: psycopg.Connection,
    me: UUID,
    them: UUID,
    friend: dict[str, Any],
    offer: Offer,
    offered: list[dict[str, Any]],
) -> None:
    """Both own what they would give, not counting what is set aside for agreed trades. From a
    private collection, only what its owner has put into this offer (`offered`) can be asked for,
    and no more of it."""
    if friend["collection_private"]:
        already = {
            CopyKey(UUID(i["scryfall_id"]), i["finish"], i["condition"], i["language"]): i[
                "quantity"
            ]
            for i in offered
        }
        if any(quantity > already.get(key, 0) for key, quantity in offer.get):
            raise InventoryError(
                403,
                f"{friend['username']} keeps their collection private, so only they can add"
                " cards from it.",
            )
    for owner, side, whose in (
        (me, offer.give, "You do not have"),
        (them, offer.get, f"{friend['username']} does not have"),
    ):
        short = conn.execute(
            f"""
            SELECT c.name
            FROM unnest(%s::uuid[], %s::text[], %s::text[], %s::text[], %s::int[])
                 AS k(scryfall_id, finish, condition, language, quantity)
            LEFT JOIN printings p USING (scryfall_id)
            LEFT JOIN cards c USING (oracle_id)
            WHERE NOT EXISTS (
                SELECT 1 FROM inventory_items i
                WHERE i.user_id = %s AND i.scryfall_id = k.scryfall_id AND i.finish = k.finish
                  AND i.condition = k.condition AND i.language = k.language
                  AND i.quantity >= k.quantity + {_set_aside("i.user_id", "k")})
            ORDER BY c.name LIMIT 1
            """,
            (*_columns(side), owner),
        ).fetchone()
        if short:
            raise InventoryError(
                409, f"{whose} enough copies of {short['name'] or 'that card'}{TO_SPARE}."
            )


def _columns(side: Sequence[tuple[CopyKey, int]]) -> tuple[list[Any], ...]:
    keys = [key for key, _ in side]
    return (
        [k.scryfall_id for k in keys],
        [k.finish for k in keys],
        [k.condition for k in keys],
        [k.language for k in keys],
        [quantity for _, quantity in side],
    )


def _write_items(conn: psycopg.Connection, trade: UUID, started: bool, offer: Offer) -> None:
    for from_starter, side in ((started, offer.give), (not started, offer.get)):
        conn.execute(
            f"""
            INSERT INTO trade_items (trade_id, from_starter, scryfall_id, finish, condition,
                                     language, quantity, price_usd)
            SELECT %s, %s, i.scryfall_id, i.finish, i.condition, i.language, i.quantity,
                   {price_of("i", "p")}
            FROM unnest(%s::uuid[], %s::text[], %s::text[], %s::text[], %s::int[])
                 AS i(scryfall_id, finish, condition, language, quantity)
            JOIN printings p USING (scryfall_id)
            """,
            (trade, from_starter, *_columns(side)),
        )


def _items(conn: psycopg.Connection, trades: list[UUID]) -> dict[UUID, list[dict[str, Any]]]:
    rows = conn.execute(
        f"""
        SELECT i.trade_id, i.from_starter, i.scryfall_id::text, p.oracle_id::text, c.name,
               p.set_code, p.set_name, p.collector_number, p.image_uris, i.finish, i.condition,
               i.language, i.quantity, i.price_usd, {price_of("i", "p")} AS price_today,
               EXISTS (SELECT 1 FROM inventory_items o
                       WHERE o.user_id = CASE WHEN i.from_starter THEN t.starter ELSE t.other END
                         AND o.scryfall_id = i.scryfall_id AND o.finish = i.finish
                         AND o.condition = i.condition AND o.language = i.language
                         AND o.quantity >= i.quantity
                             -- an agreed trade has its own copies set aside already
                             + CASE WHEN t.status = 'accepted' THEN 0
                                    ELSE {_set_aside("o.user_id", "i")} END) AS available
        FROM trade_items i
        JOIN trades t ON t.id = i.trade_id
        JOIN printings p USING (scryfall_id)
        JOIN cards c ON c.oracle_id = p.oracle_id
        WHERE i.trade_id = ANY(%s)
        ORDER BY i.price_usd * i.quantity DESC NULLS LAST, c.name, i.scryfall_id, i.finish,
                 i.condition, i.language
        """,
        (trades,),
    ).fetchall()
    by_trade: dict[UUID, list[dict[str, Any]]] = {}
    for r in rows:
        by_trade.setdefault(r["trade_id"], []).append(r)
    return by_trade


def _dollars(price: Decimal | None) -> float | None:
    return None if price is None else float(price)


def _worth(items: list[dict[str, Any]], price: str) -> float:
    return float(sum(((i[price] or Decimal(0)) * i["quantity"] for i in items), Decimal(0)))


def _shape(row: dict[str, Any], items: list[dict[str, Any]]) -> dict[str, Any]:
    """A trade as `me` sees it. Named fields only: no user IDs, nothing of what anybody paid."""
    live = row["status"] in ("open", "accepted")
    shown: dict[str, Any] = {
        "id": str(row["id"]),
        "username": row["username"],
        "private": row["collection_private"],
        "status": row["status"],
        "your_turn": row["status"] == "open" and row["my_turn"],
        "you_confirmed": row["i_confirmed"],
        "they_confirmed": row["they_confirmed"],
        "revision": row["revision"],
        "updated_on": row["updated_on"],
        "expires_on": row["expires_on"],
        "cash_usd": float(row["cash_usd"]),
        "cash_from_you": row["cash_from_me"],
    }
    for name, from_starter in (("give", row["started"]), ("get", not row["started"])):
        side = [i for i in items if i["from_starter"] == from_starter]
        shown[name] = [
            {
                "scryfall_id": i["scryfall_id"],
                "oracle_id": i["oracle_id"],
                "name": i["name"],
                "code": f"{i['set_code'].upper()} {i['collector_number']}",
                "set_name": i["set_name"],
                "finish": i["finish"],
                "condition": i["condition"],
                "language": i["language"],
                "quantity": i["quantity"],
                "price_usd": _dollars(i["price_usd"]),  # when the offer was made
                "price_today_usd": _dollars(i["price_today"]),
                # Whether its owner still has that many to spare; said only while it matters.
                "available": i["available"] if live else True,
                **first_images(i["image_uris"]),
            }
            for i in side
        ]
        shown[f"{name}_usd"] = _worth(side, "price_usd")  # when the offer was made
        shown[f"{name}_today_usd"] = _worth(side, "price_today")
    return shown
