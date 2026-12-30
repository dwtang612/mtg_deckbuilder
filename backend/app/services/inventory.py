"""A player's collection (Phase 4c): copies of printings, per user. Raw SQL, no LLM.

Every function takes `user_id` as its first argument after the connection, and every query
filters on it. Callers get it only from the verified sign-in token (`api/account.py`
`current_user`), never from request input.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

import psycopg

from app.core.collection_csv import total_paid
from app.core.search_text import straight
from app.core.set_code import readings
from app.services.accents import accented_matches
from app.services.search import escape_like
from app.services.sets import IN_SETS, find_sets

Finish = Literal["nonfoil", "foil", "etched"]
Condition = Literal["NM", "LP", "MP", "HP", "DMG"]
# Scryfall's language codes (db/schema.sql checks the same list).
Language = Literal[
    "en", "es", "fr", "de", "it", "pt", "ja", "ko", "ru", "zhs", "zht",
    "he", "la", "grc", "ar", "sa", "ph", "qya", "tlh",
]  # fmt: skip

MAX_ROWS_PER_USER = 20_000  # distinct (printing, finish, condition, language) rows
MAX_QUANTITY = 100_000  # copies in one row; also a CHECK in the schema
# A copy without a price of its own counts as one card of a pack (Dennis, 2026-12-24). It is
# worked out when read and never stored, so what a player typed is never mixed with a guess.
PACK_USD = Decimal(6)
CARDS_PER_PACK = 15
PACK_CARD_USD = round(PACK_USD / CARDS_PER_PACK, 2)
PRICE_COLUMN = {"nonfoil": "usd", "foil": "usd_foil", "etched": "usd_etched"}


class InventoryError(Exception):
    """A request we refuse, with a status and a plain message that never echoes input."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


@dataclass(frozen=True, slots=True)
class CopyKey:
    """One row of a collection: which printing, in which finish, condition and language."""

    scryfall_id: UUID
    finish: Finish
    condition: Condition
    language: Language


def find_printing(
    conn: psycopg.Connection,
    *,
    scryfall_id: UUID | None = None,
    set_code: str | None = None,
    number: str | None = None,
) -> dict[str, Any]:
    """The printing by id, or by set code and collector number; 404 if there is none."""
    if scryfall_id is not None:
        row = conn.execute(
            "SELECT scryfall_id, finishes FROM printings WHERE scryfall_id = %s", (scryfall_id,)
        ).fetchone()
    else:
        row = conn.execute(
            "SELECT scryfall_id, finishes FROM printings"
            " WHERE set_code = %s AND collector_number = %s",
            ((set_code or "").lower(), (number or "").strip()),
        ).fetchone()
    if row is None:
        raise InventoryError(404, "No printing matches that.")
    return row


def add_copies(
    conn: psycopg.Connection,
    user_id: UUID,
    key: CopyKey,
    quantity: int,
    paid_each: Decimal | None = None,
) -> int:
    """Add copies, with what each cost if known; returns how many of that row the user now
    owns."""
    paid_copies = 0 if paid_each is None else quantity
    paid_usd = Decimal(0) if paid_each is None else total_paid(paid_each, quantity)
    with conn.transaction():
        printing = find_printing(conn, scryfall_id=key.scryfall_id)
        if key.finish not in printing["finishes"]:
            raise InventoryError(422, f"That printing does not come in the {key.finish} finish.")
        owned = conn.execute(
            "SELECT quantity FROM inventory_items WHERE user_id = %s AND scryfall_id = %s"
            " AND finish = %s AND condition = %s AND language = %s FOR UPDATE",
            (user_id, key.scryfall_id, key.finish, key.condition, key.language),
        ).fetchone()
        if owned is None:
            rows = conn.execute(
                "SELECT count(*) AS n FROM inventory_items WHERE user_id = %s", (user_id,)
            ).fetchone()["n"]
            if rows >= MAX_ROWS_PER_USER:
                raise InventoryError(409, "Your collection has reached its size limit.")
        elif owned["quantity"] + quantity > MAX_QUANTITY:
            raise InventoryError(422, f"A single entry can hold at most {MAX_QUANTITY} copies.")
        return conn.execute(
            """
            INSERT INTO inventory_items
              (user_id, scryfall_id, finish, condition, language, quantity,
               paid_copies, paid_usd)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (user_id, scryfall_id, finish, condition, language) DO UPDATE
              SET quantity = inventory_items.quantity + EXCLUDED.quantity,
                  paid_copies = inventory_items.paid_copies + EXCLUDED.paid_copies,
                  paid_usd = inventory_items.paid_usd + EXCLUDED.paid_usd,
                  updated_at = now()
            RETURNING quantity
            """,
            (user_id, key.scryfall_id, key.finish, key.condition, key.language, quantity,
             paid_copies, paid_usd),
        ).fetchone()["quantity"]  # fmt: skip


def set_price(
    conn: psycopg.Connection, user_id: UUID, key: CopyKey, paid_each: Decimal | None
) -> int:
    """Record what every copy of one entry cost, or forget it (None). Returns the copies."""
    row = conn.execute(
        "UPDATE inventory_items SET updated_at = now(),"
        " paid_copies = CASE WHEN %(each)s::numeric IS NULL THEN 0 ELSE quantity END,"
        " paid_usd = coalesce(round(%(each)s::numeric * quantity, 2), 0)"
        " WHERE user_id = %(user_id)s AND scryfall_id = %(id)s AND finish = %(finish)s"
        " AND condition = %(condition)s AND language = %(language)s RETURNING quantity",
        {
            "each": paid_each,
            "user_id": user_id,
            "id": key.scryfall_id,
            "finish": key.finish,
            "condition": key.condition,
            "language": key.language,
        },
    ).fetchone()
    if row is None:
        raise InventoryError(404, "You do not own a copy like that.")
    return row["quantity"]


def clear_prices(conn: psycopg.Connection, user_id: UUID) -> int:
    """Forget every price of the user's copies, so all count as from packs; returns how many
    entries had one."""
    return conn.execute(
        "UPDATE inventory_items SET paid_copies = 0, paid_usd = 0, updated_at = now()"
        " WHERE user_id = %s AND paid_copies > 0",
        (user_id,),
    ).rowcount


def kept_paid(new_quantity: str) -> tuple[str, str]:
    """SQL for (paid_copies, paid_usd) of an entry `i` whose copies become `new_quantity`.
    Copies without a known price leave first; priced ones leave at the entry's average."""
    copies = f"least(i.paid_copies, {new_quantity})"
    return copies, f"round(i.paid_usd * {copies} / greatest(i.paid_copies, 1), 2)"


def remove_copies(conn: psycopg.Connection, user_id: UUID, key: CopyKey, quantity: int) -> int:
    """Remove copies; returns how many remain (0: the row is gone). Never removes more than
    the user owns: asking to is refused, not silently clamped."""
    with conn.transaction():
        owned = conn.execute(
            "SELECT quantity FROM inventory_items WHERE user_id = %s AND scryfall_id = %s"
            " AND finish = %s AND condition = %s AND language = %s FOR UPDATE",
            (user_id, key.scryfall_id, key.finish, key.condition, key.language),
        ).fetchone()
        if owned is None:
            raise InventoryError(404, "You do not own a copy like that.")
        have = owned["quantity"]
        if quantity > have:
            raise InventoryError(409, f"You own only {have} of that.")
        where = (user_id, key.scryfall_id, key.finish, key.condition, key.language)
        if quantity == have:
            conn.execute(
                "DELETE FROM inventory_items WHERE user_id = %s AND scryfall_id = %s"
                " AND finish = %s AND condition = %s AND language = %s",
                where,
            )
            return 0
        paid_copies, paid_usd = kept_paid("%s::int")
        left = have - quantity
        return conn.execute(
            f"UPDATE inventory_items i SET quantity = %s, paid_copies = {paid_copies},"
            f" paid_usd = {paid_usd}, updated_at = now()"
            " WHERE user_id = %s AND scryfall_id = %s AND finish = %s AND condition = %s"
            " AND language = %s RETURNING quantity",
            (left, left, left, *where),
        ).fetchone()["quantity"]


def price_of(entry: str, printing: str) -> str:
    """SQL for today's price of an entry, by its finish. Both are table names of ours."""
    return (
        f"CASE {entry}.finish WHEN 'foil' THEN {printing}.usd_foil"
        f" WHEN 'etched' THEN {printing}.usd_etched ELSE {printing}.usd END"
    )


def paid_for(entry: str) -> str:
    """SQL for what all copies of an entry cost: those with a price of their own, and the rest
    at a pack's price per card. `entry` is a table name of ours."""
    return f"({entry}.paid_usd + ({entry}.quantity - {entry}.paid_copies) * {PACK_CARD_USD})"


_PRICE = price_of("i", "p")
_ITEMS = f"""
    SELECT i.scryfall_id::text, p.oracle_id::text, c.name, p.set_code, p.set_name,
           p.collector_number, p.image_uris, i.finish, i.condition, i.language, i.quantity,
           i.paid_copies, {paid_for("i")} AS paid_usd, {_PRICE} AS price
    FROM inventory_items i
    JOIN printings p USING (scryfall_id)
    JOIN cards c ON c.oracle_id = p.oracle_id
    WHERE i.user_id = %(user_id)s
"""


# Every column of the collection, both ways. Fixed SQL chosen by key, never built from input.
# An empty cell (no price today) is last in either direction.
_BY_NAME = "name, set_code, collector_number, finish, condition, language, scryfall_id"
_NUMBER = "substring(collector_number FROM '[0-9]+')::numeric"  # 9 before 10
_COLUMNS = {
    "name": ("name",),
    "code": ("set_code", _NUMBER, "collector_number"),
    "finish": ("array_position(ARRAY['nonfoil','foil','etched'], finish)",),
    "condition": ("array_position(ARRAY['NM','LP','MP','HP','DMG'], condition)",),
    "copies": ("quantity",),
    "price": ("price",),
    "value": ("price * quantity",),
    "paid": ("paid_usd / quantity",),
    "gain": ("price * quantity - paid_usd",),
}
SORTS = {
    f"{column}_{way}": ", ".join(f"{e} {way.upper()} NULLS LAST" for e in exprs) + f", {_BY_NAME}"
    for column, exprs in _COLUMNS.items()
    for way in ("asc", "desc")
}

# What a friend may see of a collection: named here, so a field added later stays private. What
# the player paid is left out of the orders too, since the order alone would tell.
SHARED_FIELDS = (
    "scryfall_id", "oracle_id", "name", "code", "set_name", "finish", "condition", "language",
    "quantity", "price_usd", "value_usd", "image_normal", "image",
)  # fmt: skip
SHARED_TOTALS = ("entries", "copies", "cards", "value_usd", "unpriced_entries")
SHARED_SORTS = frozenset(s for s in SORTS if s.rsplit("_", 1)[0] not in ("paid", "gain"))


@dataclass(frozen=True, slots=True)
class Filters:
    """What a listed entry must match besides the search; None means any."""

    card: Sequence[str] = ()  # conditions on browse_cards `c`, fixed text only
    card_values: Mapping[str, Any] = field(default_factory=dict)  # and their bound values
    rarity: str | None = None
    finish: str | None = None
    condition: str | None = None
    min_price: float | None = None  # both: today's price of this finish, for one copy
    max_price: float | None = None
    extras: bool = False  # only cards with two copies or more, over all their printings
    missing_for: UUID | None = None  # only cards that this other player does not own
    in_set: str | None = None  # a set's code or name, or words of its name


def _matching(filters: Filters, params: dict[str, Any]) -> str:
    """The filters as SQL to add to `_ITEMS`; their values are added to `params`."""
    where = []
    if filters.card:
        params |= filters.card_values
        # browse_cards, the slim view, stays in memory on the small hosted database
        where.append(
            "p.oracle_id IN (SELECT c.oracle_id FROM browse_cards c"
            f" WHERE {' AND '.join(filters.card)})"
        )
    for column, value in (
        ("p.rarity = %(rarity)s", filters.rarity),
        ("i.finish = %(finish)s", filters.finish),
        ("i.condition = %(condition)s", filters.condition),
    ):
        if value is not None:
            where.append(column)
            params[column.split("%(")[1].removesuffix(")s")] = value
    if filters.min_price is not None:
        where.append(f"{_PRICE} >= %(min_price)s")
        params["min_price"] = Decimal(str(filters.min_price))
    if filters.max_price is not None:
        where.append(f"{_PRICE} <= %(max_price)s")
        params["max_price"] = Decimal(str(filters.max_price))
    if filters.extras:
        where.append(
            "p.oracle_id IN (SELECT x.oracle_id FROM inventory_items o"
            " JOIN printings x USING (scryfall_id) WHERE o.user_id = %(user_id)s"
            " GROUP BY x.oracle_id HAVING sum(o.quantity) > 1)"
        )
    if filters.missing_for is not None:
        where.append(
            "p.oracle_id NOT IN (SELECT x.oracle_id FROM inventory_items o"
            " JOIN printings x USING (scryfall_id) WHERE o.user_id = %(missing_for)s)"
        )
        params["missing_for"] = filters.missing_for
    if filters.in_set:
        where.append(IN_SETS)  # the caller adds its values, from `find_sets`
    return "".join(f" AND {w}" for w in where)


def list_collection(
    conn: psycopg.Connection,
    user_id: UUID,
    *,
    q: str | None,
    filters: Filters = Filters(),
    limit: int,
    offset: int,
    sort: str = "name_asc",
) -> dict[str, Any]:
    """One page of the collection in a `SORTS` order, how much of it matches (`found`), and totals
    over all of it. `q` is part of a name, or a set code ("MUL", "MUL 33")."""
    params: dict[str, Any] = {"user_id": user_id, "limit": limit, "offset": offset}
    matching = _matching(filters, params)
    if filters.in_set:
        params |= find_sets(conn, filters.in_set)
    if q:
        match = "c.name ILIKE %(pattern)s ESCAPE '\\'"
        params["pattern"] = f"%{escape_like(straight(q))}%"
        if accented := accented_matches(conn, q):
            match += " OR p.oracle_id = ANY(%(accented)s::uuid[])"
            params["accented"] = list(accented)
        for n, (code, numbers) in enumerate(readings(q)):
            params |= {f"code_{n}": code, f"numbers_{n}": numbers}
            match += (
                f" OR (p.set_code = %(code_{n})s AND (%(numbers_{n})s::text[] IS NULL"
                f" OR lower(p.collector_number) = ANY(%(numbers_{n})s::text[])))"
            )
        matching += f" AND ({match})"
    rows = conn.execute(
        f"SELECT * FROM ({_ITEMS}{matching}) AS mine ORDER BY {SORTS[sort]}"
        " LIMIT %(limit)s OFFSET %(offset)s",
        params,
    ).fetchall()
    totals = collection_totals(conn, user_id)
    found = {name: totals[name] for name in ("entries", "copies", "value_usd")}
    if matching:
        found = conn.execute(
            "SELECT count(*) AS entries, coalesce(sum(quantity), 0) AS copies,"
            f" coalesce(sum(quantity * price), 0) AS value_usd FROM ({_ITEMS}{matching}) AS mine",
            params,
        ).fetchone()
        found["value_usd"] = float(found["value_usd"])
    return {"items": [_shape(r) for r in rows], "found": found, "totals": totals}


def shared_collection(conn: psycopg.Connection, owner_id: UUID, **listing: Any) -> dict[str, Any]:
    """`list_collection` as a friend may see it. The one function here whose user is not the caller:
    `api/friends.py` calls it only after `find_friend`."""
    if listing["sort"] not in SHARED_SORTS:
        raise InventoryError(422, "unknown sort")
    page = list_collection(conn, owner_id, **listing)
    return {
        "items": [{name: item[name] for name in SHARED_FIELDS} for item in page["items"]],
        "found": page["found"],
        "totals": {name: page["totals"][name] for name in SHARED_TOTALS},
    }


def collection_totals(conn: psycopg.Connection, user_id: UUID) -> dict[str, Any]:
    """What the whole collection holds, cost and is worth at today's prices."""
    totals = conn.execute(
        f"""
        SELECT count(*) AS entries, coalesce(sum(quantity), 0) AS copies,
               count(DISTINCT oracle_id) AS cards,
               coalesce(sum(quantity * price), 0) AS value_usd,
               count(*) FILTER (WHERE price IS NULL) AS unpriced_entries,
               coalesce(sum(paid_copies), 0) AS paid_copies,
               coalesce(sum(paid_usd), 0) AS paid_usd,
               coalesce(sum(quantity) FILTER (WHERE price IS NOT NULL), 0) AS gain_copies,
               sum(quantity * price - paid_usd) AS gain_usd
        FROM (
            SELECT p.oracle_id, i.quantity, i.paid_copies, {paid_for("i")} AS paid_usd,
                   {_PRICE} AS price
            FROM inventory_items i JOIN printings p USING (scryfall_id)
            WHERE i.user_id = %s
        ) AS mine
        """,
        (user_id,),
    ).fetchone()
    return {
        "entries": totals["entries"],
        "copies": totals["copies"],
        "cards": totals["cards"],
        "value_usd": float(totals["value_usd"]),
        "unpriced_entries": totals["unpriced_entries"],
        "paid_usd": float(totals["paid_usd"]),
        "paid_copies": totals["paid_copies"],
        # Only copies with a price today can be compared.
        "gain_usd": _money(totals["gain_usd"]),
        "gain_copies": totals["gain_copies"],
    }


def export_rows(conn: psycopg.Connection, user_id: UUID) -> list[dict[str, Any]]:
    """Every entry the user owns, in the order the collection lists them, for the CSV export.
    At most MAX_ROWS_PER_USER rows, so the whole file fits comfortably in memory."""
    return conn.execute(
        """
        SELECT c.name, p.set_code, p.set_name, p.collector_number, i.finish, i.quantity,
               i.condition, i.language, i.scryfall_id::text, i.paid_copies, i.paid_usd
        FROM inventory_items i
        JOIN printings p USING (scryfall_id)
        JOIN cards c ON c.oracle_id = p.oracle_id
        WHERE i.user_id = %s
        ORDER BY c.name, p.set_code, p.collector_number, i.finish, i.condition, i.language
        """,
        (user_id,),
    ).fetchall()


def card_holdings(conn: psycopg.Connection, user_id: UUID, oracle_id: UUID) -> dict[str, Any]:
    """Every copy the user owns of one card, across all its printings ("do I own Sol Ring?")."""
    rows = conn.execute(
        _ITEMS + " AND p.oracle_id = %(oracle_id)s"
        " ORDER BY p.set_code, p.collector_number, i.finish, i.condition, i.language",
        {"user_id": user_id, "oracle_id": oracle_id},
    ).fetchall()
    return {"copies": sum(r["quantity"] for r in rows), "items": [_shape(r) for r in rows]}


def delete_entries(conn: psycopg.Connection, user_id: UUID, keys: list[CopyKey]) -> int:
    """Remove the user's entries among `keys`, every copy; returns how many were deleted."""
    with conn.transaction():
        return conn.execute(
            """
            DELETE FROM inventory_items i
            USING unnest(%s::uuid[], %s::text[], %s::text[], %s::text[])
                AS k(scryfall_id, finish, condition, language)
            WHERE i.user_id = %s AND i.scryfall_id = k.scryfall_id AND i.finish = k.finish
              AND i.condition = k.condition AND i.language = k.language
            """,
            (
                [k.scryfall_id for k in keys],
                [k.finish for k in keys],
                [k.condition for k in keys],
                [k.language for k in keys],
                user_id,
            ),
        ).rowcount


def delete_collection(conn: psycopg.Connection, user_id: UUID) -> int:
    """Remove every copy the user owns; returns how many entries were deleted."""
    with conn.transaction():
        return conn.execute("DELETE FROM inventory_items WHERE user_id = %s", (user_id,)).rowcount


def first_images(image_uris: dict[str, Any] | None) -> dict[str, str | None]:
    """The front of a printing, small and at reading size."""
    images = image_uris or {}
    first = ((images.get("faces") or [images])[0] if images else {}) or {}
    return {
        "image_normal": first.get("normal") or first.get("small"),
        "image": first.get("small") or first.get("normal"),
    }


def _money(amount: Decimal | None) -> float | None:
    return float(amount) if amount is not None else None


def _shape(r: dict[str, Any]) -> dict[str, Any]:
    price: Decimal | None = r["price"]
    paid, copies = r["paid_usd"], r["quantity"]
    return {
        "scryfall_id": r["scryfall_id"],
        "oracle_id": r["oracle_id"],
        "name": r["name"],
        "code": f"{r['set_code'].upper()} {r['collector_number']}",
        "set_name": r["set_name"],
        "finish": r["finish"],
        "condition": r["condition"],
        "language": r["language"],
        "quantity": r["quantity"],
        "price_usd": float(price) if price is not None else None,
        "value_usd": float(price * r["quantity"]) if price is not None else None,
        "paid_copies": r["paid_copies"],  # with a price of their own; the rest are from a pack
        "paid_usd": float(paid),
        "paid_each_usd": round(float(paid / copies), 2),
        "gain_usd": float(price * copies - paid) if price is not None else None,
        **first_images(r["image_uris"]),
    }
