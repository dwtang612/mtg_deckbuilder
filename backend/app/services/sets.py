"""Which sets a player means by what they type: a code, a name, or part of a name."""

from __future__ import annotations

from uuid import UUID

import psycopg

from app.core.search_text import straight, words
from app.services.search import escape_like
from app.services.suggestions import MAX_NAMES

_OWNED = "JOIN inventory_items i ON i.scryfall_id = p.scryfall_id AND i.user_id = %(owner)s"


def find_sets(conn: psycopg.Connection, typed: str) -> list[str]:
    """The codes of the sets meant, lower case: the set with this code, else the one with exactly
    this name, else every set whose name holds all of the words. A code we do not know is given
    back as it is, and matches no card."""
    typed = straight(typed).strip()
    exact = conn.execute(
        "SELECT code FROM sets WHERE code = lower(%(typed)s) OR lower(name) = lower(%(typed)s)"
        " ORDER BY code = lower(%(typed)s) DESC, code LIMIT 1",
        {"typed": typed},
    ).fetchone()
    if exact:
        return [exact["code"]]
    parts = [f"%{escape_like(word)}%" for word in words(typed)]
    rows = conn.execute(
        r"SELECT code FROM sets WHERE %(any)s AND name ILIKE ALL(%(parts)s::text[])",
        {"any": bool(parts), "parts": parts},
    ).fetchall()
    return [r["code"] for r in rows] or [typed.lower()]


def suggest_sets(conn: psycopg.Connection, typed: str, owner: UUID | None = None) -> list[str]:
    """Names of sets with cards to offer while typing: the one with this code first, then names
    starting with it, then those with a word that does, then the rest, the newest first in each.
    With `owner`, only sets that player has a card of; for anyone but the caller, check first that
    they may see that collection."""
    part = straight(typed).strip()
    if len(part) < 2:
        return []
    like = escape_like(part)
    rows = conn.execute(
        f"""
        SELECT s.name FROM sets s
        WHERE (s.code = lower(%(part)s) OR s.name ILIKE %(holds)s)
          AND EXISTS (SELECT 1 FROM printings p {_OWNED if owner else ""} WHERE p.set_code = s.code)
        ORDER BY CASE WHEN s.code = lower(%(part)s) THEN 0 WHEN s.name ILIKE %(starts)s THEN 1
                      WHEN s.name ILIKE %(word)s THEN 2 ELSE 3 END,
                 s.released_at DESC NULLS LAST, s.name
        LIMIT %(limit)s
        """,
        {
            "part": part,
            "holds": f"%{like}%",
            "starts": f"{like}%",
            "word": f"% {like}%",
            "owner": owner,
            "limit": MAX_NAMES,
        },
    ).fetchall()
    return list(dict.fromkeys(r["name"] for r in rows))
