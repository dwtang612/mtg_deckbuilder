"""The swap of a finished trade (version 1.5): cards leave one collection and enter the other.

What the cards of a trade cost carries over (Dennis, 2026-12-29): the ones received count as having
cost what the ones given did, plus the cash paid or less the cash received. So a trade changes what
a player paid in all by the cash alone, and gives no gain or loss of its own.
"""

from __future__ import annotations

from collections.abc import Sequence
from decimal import ROUND_DOWN, Decimal
from uuid import UUID

import psycopg

from app.services.inventory import (
    MAX_QUANTITY,
    MAX_ROWS_PER_USER,
    PACK_CARD_USD,
    InventoryError,
    kept_paid,
    paid_for,
)

CENT = Decimal("0.01")
_SAME = (
    "i.scryfall_id = t.scryfall_id AND i.finish = t.finish AND i.condition = t.condition"
    " AND i.language = t.language"
)


def lock_collections(conn: psycopg.Connection, *players: UUID) -> None:
    """Hold these collections until the change is saved, always in the same order. Imports take the
    same lock (services/collection_import.py)."""
    for player in sorted(map(str, players)):
        conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (player,))


def shares(total: Decimal, weights: Sequence[Decimal]) -> list[Decimal]:
    """Divide an amount by weight, in whole cents that add up to it exactly."""
    whole = sum(weights, Decimal(0))
    if not whole:
        weights, whole = [Decimal(1)] * len(weights), Decimal(len(weights))
    parts, given, weighed = [], Decimal(0), Decimal(0)
    for weight in weights:
        weighed += weight
        upto = (total * weighed / whole).quantize(CENT, ROUND_DOWN)
        parts.append(upto - given)
        given = upto
    return parts


def swap(
    conn: psycopg.Connection,
    trade: UUID,
    starter: tuple[UUID, str],
    other: tuple[UUID, str],
    cash_from_starter: Decimal,
) -> None:
    """Move the cards both ways. `starter` and `other` are each player's ID and username;
    `cash_from_starter` is below zero if the other pays. Raises if a card is gone or a collection is
    full; the caller's transaction then undoes all of it. Call with the pair locked."""
    lock_collections(conn, starter[0], other[0])
    cost = {side: _take(conn, trade, side, *who) for side, who in ((True, starter), (False, other))}
    _put(conn, trade, True, *other, cost[False] - cash_from_starter)
    _put(conn, trade, False, *starter, cost[True] + cash_from_starter)


def _take(
    conn: psycopg.Connection, trade: UUID, from_starter: bool, player: UUID, name: str
) -> Decimal:
    """Take one side's cards out of its owner's collection; returns what those copies cost them."""
    values = {"trade": trade, "side": from_starter, "player": player}
    owned = conn.execute(
        f"""
        SELECT {paid_for("i")} AS cost
        FROM inventory_items i JOIN trade_items t ON {_SAME}
        WHERE t.trade_id = %(trade)s AND t.from_starter = %(side)s AND i.user_id = %(player)s
        ORDER BY i.scryfall_id, i.finish, i.condition, i.language FOR UPDATE OF i
        """,
        values,
    ).fetchall()
    short = conn.execute(
        f"""
        SELECT c.name FROM trade_items t
        JOIN printings p USING (scryfall_id) JOIN cards c USING (oracle_id)
        WHERE t.trade_id = %(trade)s AND t.from_starter = %(side)s AND NOT EXISTS (
            SELECT 1 FROM inventory_items i
            WHERE i.user_id = %(player)s AND {_SAME} AND i.quantity >= t.quantity)
        ORDER BY c.name LIMIT 1
        """,
        values,
    ).fetchone()
    if short:
        raise InventoryError(
            409,
            f"{name} no longer has enough copies of {short['name']}, so nothing was changed.",
        )
    conn.execute(
        f"DELETE FROM inventory_items i USING trade_items t WHERE {_SAME}"
        " AND t.trade_id = %(trade)s AND t.from_starter = %(side)s AND i.user_id = %(player)s"
        " AND i.quantity = t.quantity",
        values,
    )
    paid_copies, paid_usd = kept_paid("(i.quantity - t.quantity)")
    left = conn.execute(
        f"""
        UPDATE inventory_items i SET quantity = i.quantity - t.quantity,
               paid_copies = {paid_copies}, paid_usd = {paid_usd}, updated_at = now()
        FROM trade_items t
        WHERE {_SAME} AND t.trade_id = %(trade)s AND t.from_starter = %(side)s
          AND i.user_id = %(player)s
        RETURNING {paid_for("i")} AS cost
        """,
        values,
    ).fetchall()
    return sum((r["cost"] for r in owned), Decimal(0)) - sum((r["cost"] for r in left), Decimal(0))


def _put(
    conn: psycopg.Connection,
    trade: UUID,
    from_starter: bool,
    player: UUID,
    name: str,
    cost: Decimal,
) -> None:
    """Put one side's cards into the other player's collection. `cost` is divided among them by
    their prices when they were offered; more cash than the given cards cost leaves it at 0."""
    items = conn.execute(
        "SELECT scryfall_id, finish, condition, language, quantity,"
        " quantity * coalesce(price_usd, %s) AS worth"
        " FROM trade_items WHERE trade_id = %s AND from_starter = %s"
        " ORDER BY scryfall_id, finish, condition, language",
        (PACK_CARD_USD, trade, from_starter),
    ).fetchall()
    if not items:
        return
    parts = shares(max(cost, Decimal(0)), [i["worth"] for i in items])
    try:
        conn.execute(
            """
            INSERT INTO inventory_items AS mine (user_id, scryfall_id, finish, condition, language,
                                                 quantity, paid_copies, paid_usd)
            SELECT %s, scryfall_id, finish, condition, language, quantity, quantity, paid
            FROM unnest(%s::uuid[], %s::text[], %s::text[], %s::text[], %s::int[], %s::numeric[])
                 AS k(scryfall_id, finish, condition, language, quantity, paid)
            ON CONFLICT (user_id, scryfall_id, finish, condition, language) DO UPDATE
              SET quantity = mine.quantity + EXCLUDED.quantity,
                  paid_copies = mine.paid_copies + EXCLUDED.paid_copies,
                  paid_usd = mine.paid_usd + EXCLUDED.paid_usd,
                  updated_at = now()
            """,
            (
                player,
                *(
                    [i[column] for i in items]
                    for column in ("scryfall_id", "finish", "condition", "language", "quantity")
                ),
                parts,
            ),
        )
    except psycopg.errors.CheckViolation:
        raise InventoryError(
            409, f"{name} would have more than {MAX_QUANTITY:,} copies of one card."
        ) from None
    rows = conn.execute(
        "SELECT count(*) AS n FROM inventory_items WHERE user_id = %s", (player,)
    ).fetchone()["n"]
    if rows > MAX_ROWS_PER_USER:
        raise InventoryError(409, f"There is no room for these cards in {name}'s collection.")
