"""The release timeline on the home page: the newest sets and those to come. Free, read-only."""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any

import psycopg
from fastapi import APIRouter, Depends

from app.api.cards import PART, listing_cache, name_cache, printings_by_id
from app.api.limits import free_rate_limit
from app.db import get_pool
from app.services.sets import suggest_sets

router = APIRouter(prefix="/api/sets", tags=["sets"], dependencies=[Depends(free_rate_limit)])

# Releases of their own. Commander decks, promos, tokens and the like come out beside one of these
# and name it as their parent; box sets and Secret Lairs are left out too.
MAIN_TYPES = ["expansion", "core", "masters", "draft_innovation"]
OUT, COMING, CARDS = 3, 5, 9  # sets already out, sets to come, cards shown of each


def _today() -> date:
    return datetime.now(UTC).date()


@router.get("/timeline")
def timeline() -> dict[str, Any]:
    """The last three sets that came out and up to five announced ones, oldest first, each with
    how many different cards of it are known and the nine dearest of them."""
    today = _today()
    key = ("timeline", today)
    if (hit := listing_cache.get(key)) is not None:
        return hit
    with get_pool().connection() as conn:
        rows = conn.execute(
            """
            WITH main AS (
                SELECT code, name, released_at, icon_uri FROM sets
                WHERE set_type = ANY(%(types)s) AND parent_code IS NULL AND NOT digital
                  AND released_at IS NOT NULL
            )
            (SELECT * FROM main WHERE released_at <= %(today)s
             ORDER BY released_at DESC, code LIMIT %(out)s)
            UNION ALL
            (SELECT * FROM main WHERE released_at > %(today)s
             ORDER BY released_at, code LIMIT %(coming)s)
            ORDER BY released_at, code
            """,
            {"types": MAIN_TYPES, "today": today, "out": OUT, "coming": COMING},
        ).fetchall()
        result = {"sets": [_shape(conn, r) for r in rows]}
    listing_cache.put(key, result)
    return result


@router.get("/names")
def names(q: PART) -> dict[str, Any]:
    """Up to 8 names of sets to offer while typing a name or a code, the likeliest first."""
    key = ("sets", q.strip().lower())
    if (hit := name_cache.get(key)) is not None:
        return hit
    with get_pool().connection() as conn:
        result = {"names": suggest_sets(conn, q)}
    name_cache.put(key, result)
    return result


def _shape(conn: psycopg.Connection, row: dict[str, Any]) -> dict[str, Any]:
    # From the slim view: it is in the database's memory, which the full table is not.
    known = conn.execute(
        "SELECT count(DISTINCT oracle_id) AS n FROM browse_printings WHERE set_code = %s",
        (row["code"],),
    ).fetchone()["n"]
    dearest = conn.execute(
        """
        SELECT scryfall_id FROM (
            SELECT DISTINCT ON (oracle_id) scryfall_id, price FROM browse_printings
            WHERE set_code = %s ORDER BY oracle_id, price DESC NULLS LAST, scryfall_id
        ) one_each
        ORDER BY price DESC NULLS LAST, scryfall_id LIMIT %s
        """,
        (row["code"], CARDS),
    ).fetchall()
    return {
        "code": row["code"].upper(),
        "name": row["name"],
        "released_at": row["released_at"].isoformat(),
        "icon": row["icon_uri"],
        "known": known,
        "cards": printings_by_id(conn, [r["scryfall_id"] for r in dearest]),
    }
