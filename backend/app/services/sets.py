"""Which sets a player means by what they type: a code, a name, or part of a name."""

from __future__ import annotations

from uuid import UUID

import psycopg

from app.core.search_text import straight, words
from app.core.set_code import Reading, readings
from app.services.search import escape_like
from app.services.suggestions import MAX_NAMES

_OWNED = "JOIN inventory_items i ON i.scryfall_id = p.scryfall_id AND i.user_id = %(owner)s"


# On printings `p`, with the values `find_sets` gives.
IN_SETS = (
    "p.set_code = ANY(%(sets)s::text[]) AND (%(set_numbers)s::text[] IS NULL"
    " OR lower(p.collector_number) = ANY(%(set_numbers)s::text[]))"
)


def find_code(conn: psycopg.Connection, typed: str) -> Reading | None:
    """What is typed as the code of a set that has cards, with or without a collector number."""
    for code, numbers in readings(typed):
        if conn.execute("SELECT 1 FROM printings WHERE set_code = %s LIMIT 1", (code,)).fetchone():
            return code, numbers
    return None


def find_sets(conn: psycopg.Connection, typed: str) -> dict[str, list[str] | None]:
    """The sets meant, as values for `IN_SETS`: the set with this code, else the one with exactly
    this name, else one card of a set ("MUL 33"), else every set whose name holds all of the words.
    A code we do not know is given back as it is, and matches no card."""
    typed = straight(typed).strip()
    exact = conn.execute(
        "SELECT code FROM sets WHERE code = lower(%(typed)s) OR lower(name) = lower(%(typed)s)"
        " ORDER BY code = lower(%(typed)s) DESC, code LIMIT 1",
        {"typed": typed},
    ).fetchone()
    if exact:
        return {"sets": [exact["code"]], "set_numbers": None}
    if (read := find_code(conn, typed)) is not None:
        return {"sets": [read[0]], "set_numbers": read[1]}
    parts = [f"%{escape_like(word)}%" for word in words(typed)]
    rows = conn.execute(
        r"SELECT code FROM sets WHERE %(any)s AND name ILIKE ALL(%(parts)s::text[])",
        {"any": bool(parts), "parts": parts},
    ).fetchall()
    return {"sets": [r["code"] for r in rows] or [typed.lower()], "set_numbers": None}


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
