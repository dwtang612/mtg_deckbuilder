"""Card names offered while a player types in a search box."""

from __future__ import annotations

from uuid import UUID

import psycopg

from app.services.search import escape_like

MAX_NAMES = 8

_OWNED = """
    AND c.oracle_id IN (SELECT p.oracle_id FROM inventory_items i
                        JOIN printings p USING (scryfall_id) WHERE i.user_id = %(owner)s)
"""


def suggest_names(conn: psycopg.Connection, q: str, owner: UUID | None = None) -> list[str]:
    """Names that hold `q`: those starting with it first, then those with a word starting with
    it, then the rest, the most played first in each. With `owner`, only cards that player has;
    for anyone but the caller, check first that they may see that collection."""
    if len(q.strip()) < 2:  # spaces alone would match nearly everything
        return []
    part = escape_like(q.strip())
    rows = conn.execute(
        rf"""
        SELECT c.name FROM browse_cards c
        WHERE c.name ILIKE %(holds)s ESCAPE '\' {_OWNED if owner else ""}
        GROUP BY c.name  -- some names belong to several cards
        ORDER BY CASE WHEN c.name ILIKE %(starts)s ESCAPE '\' THEN 0
                      WHEN c.name ILIKE %(word)s ESCAPE '\' THEN 1 ELSE 2 END,
                 min(c.edhrec_rank) NULLS LAST, c.name
        LIMIT %(limit)s
        """,
        {
            "holds": f"%{part}%",
            "starts": f"{part}%",
            "word": f"% {part}%",
            "owner": owner,
            "limit": MAX_NAMES,
        },
    ).fetchall()
    return [r["name"] for r in rows]
