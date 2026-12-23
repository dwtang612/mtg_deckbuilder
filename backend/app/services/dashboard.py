"""The dashboard (Phase 8b): what a collection was worth over time, and where its value is.

As in `inventory.py`, every function takes the user ID from the verified token and every query
filters on it. The history comes from the daily sync (`ingest/value_history.py`); nothing here
fills in a day that was not recorded.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

import psycopg

from app.services.inventory import collection_totals

MOVERS = 5  # shown each way
TOP_CARDS = 10
BUYS = 5  # best and worst, each


def dashboard(conn: psycopg.Connection, user_id: UUID) -> dict[str, Any]:
    history = conn.execute(
        "SELECT day, value_usd, paid_usd, copies FROM collection_values"
        " WHERE user_id = %s ORDER BY day",
        (user_id,),
    ).fetchall()
    entries = [Holding(**r) for r in conn.execute(_HOLDINGS, (user_id,)).fetchall()]
    gains = sorted((e for e in entries if e.gain), key=lambda e: (-e.gain, e.scryfall_id))
    top = entries[:TOP_CARDS]
    best = [e for e in gains if e.gain > 0][:BUYS]
    worst = [e for e in reversed(gains) if e.gain < 0][:BUYS]
    names = _names(conn, {e.scryfall_id for e in (*top, *best, *worst)})
    return {
        "totals": collection_totals(conn, user_id),
        "stats": _stats(entries),
        "history": [
            {
                "day": r["day"].isoformat(),
                "value_usd": float(r["value_usd"]),
                "paid_usd": float(r["paid_usd"]),
                "copies": r["copies"],
            }
            for r in history
        ],
        "breakdown": _breakdown(conn, user_id),
        "concentration": concentration([(e.price, e.quantity) for e in entries]),
        "top_cards": [_shape(e, names) for e in top],
        "best_buys": [_shape(e, names) for e in best],
        "worst_buys": [_shape(e, names) for e in worst],
    }


@dataclass(frozen=True, slots=True)
class Holding:
    """One entry of the collection that has a price today."""

    scryfall_id: UUID
    finish: str
    condition: str
    language: str
    quantity: int
    paid_copies: int
    paid_usd: Decimal
    price: Decimal

    @property
    def value(self) -> Decimal:
        return self.price * self.quantity

    @property
    def gain(self) -> Decimal | None:
        return self.price * self.paid_copies - self.paid_usd if self.paid_copies else None


# At most 20,000 small rows (MAX_ROWS_PER_USER); names are looked up only for the cards shown.
_HOLDINGS = """
SELECT * FROM (
    SELECT i.scryfall_id, i.finish, i.condition, i.language, i.quantity, i.paid_copies, i.paid_usd,
           CASE i.finish WHEN 'foil' THEN p.usd_foil WHEN 'etched' THEN p.usd_etched
                ELSE p.usd END AS price
    FROM inventory_items i JOIN printings p USING (scryfall_id)
    WHERE i.user_id = %s
) AS mine
WHERE price IS NOT NULL
ORDER BY price * quantity DESC, scryfall_id, finish, condition, language
"""


def _names(conn: psycopg.Connection, ids: set[UUID]) -> dict[UUID, tuple[str, str]]:
    rows = conn.execute(
        "SELECT p.scryfall_id, c.name, upper(p.set_code) || ' ' || p.collector_number AS code"
        " FROM printings p JOIN cards c USING (oracle_id) WHERE p.scryfall_id = ANY(%s)",
        (list(ids),),
    ).fetchall()
    return {r["scryfall_id"]: (r["name"], r["code"]) for r in rows}


def _shape(e: Holding, names: dict[UUID, tuple[str, str]]) -> dict[str, Any]:
    name, code = names[e.scryfall_id]
    return {
        "scryfall_id": str(e.scryfall_id),
        "name": name,
        "code": code,
        "finish": e.finish,
        "condition": e.condition,
        "language": e.language,
        "copies": e.quantity,
        "price_usd": float(e.price),
        "value_usd": float(e.value),
        "paid_each_usd": round(float(e.paid_usd / e.paid_copies), 2) if e.paid_copies else None,
        "gain_usd": float(e.gain) if e.gain is not None else None,
    }


def _stats(entries: list[Holding]) -> dict[str, float | None]:
    """Figures about copies with a price today. `gain_percent` compares only copies with a
    known cost too, as the gain itself does."""
    copies = sum(e.quantity for e in entries)
    value = sum(e.value for e in entries)
    cost = sum(e.paid_usd for e in entries)
    gain = sum(e.gain or 0 for e in entries)
    return {
        "average_usd": round(float(value / copies), 2) if copies else None,
        "median_usd": _median(entries, copies),
        "top_share": float(sum(e.value for e in entries[:TOP_CARDS]) / value) if value else None,
        "gain_percent": float(gain / cost * 100) if cost else None,
    }


def _median(entries: list[Holding], copies: int) -> float | None:
    """The price in the middle when every copy is lined up by price."""
    seen = 0
    for e in sorted(entries, key=lambda e: e.price):
        seen += e.quantity
        if seen * 2 >= copies:
            return float(e.price)
    return None


def concentration(holdings: list[tuple[Decimal, int]], steps: int = 50) -> list[float]:
    """How much of the value the dearest copies hold: item k is the share of the value held by
    the dearest k / steps of all copies. Empty when nothing has a value."""
    dearest = sorted(holdings, reverse=True)
    copies = sum(q for _, q in dearest)
    value = float(sum(price * q for price, q in dearest))
    if not value:
        return []
    shares, held, passed, at = [], 0.0, 0, 0
    for k in range(steps + 1):
        upto = copies * k / steps
        while at < len(dearest) and passed + dearest[at][1] <= upto:
            held += float(dearest[at][0]) * dearest[at][1]
            passed += dearest[at][1]
            at += 1
        part = float(dearest[at][0]) * (upto - passed) if at < len(dearest) else 0.0
        shares.append(round(min((held + part) / value, 1.0), 4))
    return shares


# browse_cards, not cards: the slim view stays in memory on the small hosted database. A card
# added since the view was built still counts, as "Other".
_BREAKDOWN = """
WITH mine AS (
    SELECT p.set_code, p.set_name, coalesce(p.rarity, 'other') AS rarity, i.finish, i.condition,
           coalesce(to_char(p.released_at, 'YYYY'), 'Unknown') AS year, i.quantity, i.price,
           i.quantity * i.price AS value,
           CASE WHEN price IS NULL THEN 'No price' WHEN price < 0.25 THEN 'Under $0.25'
                WHEN price < 1 THEN '$0.25 to $1' WHEN price < 5 THEN '$1 to $5'
                WHEN price < 20 THEN '$5 to $20' WHEN price < 50 THEN '$20 to $50'
                ELSE '$50 and up' END AS price_band,
           CASE WHEN b.oracle_id IS NULL THEN 'Other'
                WHEN cardinality(b.color_identity) = 0 THEN 'Colorless'
                WHEN cardinality(b.color_identity) > 1 THEN 'Multicolor'
                ELSE CASE b.color_identity[1] WHEN 'W' THEN 'White' WHEN 'U' THEN 'Blue'
                     WHEN 'B' THEN 'Black' WHEN 'R' THEN 'Red' ELSE 'Green' END
           END AS color,
           coalesce((
               SELECT t FROM unnest(ARRAY['Creature', 'Planeswalker', 'Battle', 'Instant',
                                          'Sorcery', 'Artifact', 'Enchantment', 'Land'])
                             WITH ORDINALITY AS types(t, place)
               WHERE split_part(b.type_line, ' // ', 1) LIKE '%%' || t || '%%'
               ORDER BY place LIMIT 1), 'Other') AS type
    FROM (
        SELECT i.scryfall_id, i.finish, i.condition, i.quantity,
               CASE i.finish WHEN 'foil' THEN p.usd_foil WHEN 'etched' THEN p.usd_etched
                    ELSE p.usd END AS price
        FROM inventory_items i JOIN printings p USING (scryfall_id)
        WHERE i.user_id = %s
    ) AS i
    JOIN printings p USING (scryfall_id)
    LEFT JOIN browse_cards b ON b.oracle_id = p.oracle_id
)
SELECT CASE 0 WHEN grouping(set_code) THEN 'set' WHEN grouping(color) THEN 'color'
              WHEN grouping(rarity) THEN 'rarity' WHEN grouping(type) THEN 'type'
              WHEN grouping(finish) THEN 'finish' WHEN grouping(condition) THEN 'condition'
              WHEN grouping(price_band) THEN 'price' ELSE 'year' END AS part,
       coalesce(set_name, color, rarity, type, finish, condition, price_band, year) AS name,
       upper(set_code) AS code, sum(quantity) AS copies, coalesce(sum(value), 0) AS value_usd
FROM mine
GROUP BY GROUPING SETS ((set_code, set_name), (color), (rarity), (type), (finish), (condition),
                        (price_band), (year))
ORDER BY value_usd DESC, name, code
"""
PARTS = ("set", "color", "rarity", "type", "finish", "condition", "price", "year")


def _breakdown(conn: psycopg.Connection, user_id: UUID) -> dict[str, list[dict[str, Any]]]:
    parts: dict[str, list[dict[str, Any]]] = {part: [] for part in PARTS}
    for r in conn.execute(_BREAKDOWN, (user_id,)).fetchall():
        parts[r["part"]].append(
            {
                "name": r["name"],
                "code": r["code"],
                "copies": r["copies"],
                "value_usd": float(r["value_usd"]),
            }
        )
    return parts


# The price a card had about `days` ago is the last one recorded up to then. Prices are kept
# weekly, then monthly, so it may be up to a month older; anything older than that is not an
# answer to the question.
_MOVERS = """
WITH mine AS (
    SELECT scryfall_id, finish, sum(quantity) AS quantity
    FROM inventory_items WHERE user_id = %(user_id)s GROUP BY scryfall_id, finish
), moved AS (
    SELECT m.scryfall_id, m.finish, m.quantity, p.oracle_id, p.set_code, p.collector_number,
           past.day,
           CASE m.finish WHEN 'foil' THEN past.usd_foil WHEN 'etched' THEN past.usd_etched
                ELSE past.usd END AS before,
           CASE m.finish WHEN 'foil' THEN p.usd_foil WHEN 'etched' THEN p.usd_etched
                ELSE p.usd END AS price
    FROM mine m
    JOIN printings p USING (scryfall_id)
    JOIN LATERAL (
        SELECT * FROM owned_prices o
        WHERE o.scryfall_id = m.scryfall_id AND o.day BETWEEN %(oldest)s AND %(target)s
        ORDER BY o.day DESC LIMIT 1
    ) AS past ON true
), ranked AS (
    SELECT *, (price - before) * quantity AS change,
           row_number() OVER (ORDER BY (price - before) * quantity DESC, scryfall_id) AS up,
           row_number() OVER (ORDER BY (price - before) * quantity, scryfall_id) AS down
    FROM moved WHERE price <> before
)
SELECT r.*, c.name FROM ranked r JOIN cards c USING (oracle_id)
WHERE (change > 0 AND up <= %(shown)s) OR (change < 0 AND down <= %(shown)s)
ORDER BY abs(change) DESC, c.name, r.scryfall_id
"""


def movers(
    conn: psycopg.Connection, user_id: UUID, days: int, today: date | None = None
) -> dict[str, Any]:
    """The player's cards whose price changed most over about `days` days, times the copies
    they own now. `first_day` is when we began saving prices of cards they own."""
    target = (today or datetime.now(UTC).date()) - timedelta(days=days)
    rows = conn.execute(
        _MOVERS,
        {
            "user_id": user_id,
            "target": target,
            "oldest": target - timedelta(days=31),
            "shown": MOVERS,
        },
    ).fetchall()
    first = conn.execute(
        "SELECT min(o.day) AS day FROM owned_prices o WHERE EXISTS (SELECT 1 FROM inventory_items i"
        " WHERE i.scryfall_id = o.scryfall_id AND i.user_id = %s)",
        (user_id,),
    ).fetchone()["day"]
    shaped = [
        {
            "scryfall_id": str(r["scryfall_id"]),
            "name": r["name"],
            "code": f"{r['set_code'].upper()} {r['collector_number']}",
            "finish": r["finish"],
            "copies": r["quantity"],
            "since": r["day"].isoformat(),
            "before_usd": float(r["before"]),
            "price_usd": float(r["price"]),
            "change_usd": float(r["change"]),
        }
        for r in rows
    ]
    return {
        "days": days,
        "first_day": first.isoformat() if first else None,
        "gainers": [r for r in shaped if r["change_usd"] > 0],
        "losers": [r for r in shaped if r["change_usd"] < 0],
    }
