"""Finds names with accents when the search has none ("nazgul" for Nazgûl).

Only about 100 names of 35,000 have any, so they are kept in memory and compared here. The
database's own name search, and the index that makes it fast, stay as they are."""

from __future__ import annotations

import time
from uuid import UUID

import psycopg

from app.core.search_text import plain, straight

_KEPT_SECONDS = 3600  # names change once a day
_kept: tuple[float, list[tuple[UUID, str]]] | None = None


def forget() -> None:
    global _kept
    _kept = None


def _accented(conn: psycopg.Connection) -> list[tuple[UUID, str]]:
    global _kept
    if _kept is None or time.monotonic() - _kept[0] > _KEPT_SECONDS:
        # only a name with a letter beyond plain English takes more bytes than letters
        rows = conn.execute(
            "SELECT oracle_id, name FROM browse_cards WHERE octet_length(name) <> length(name)"
        ).fetchall()
        _kept = (time.monotonic(), [(r["oracle_id"], r["name"]) for r in rows])
    return _kept[1]


def accented_matches(conn: psycopg.Connection, q: str) -> dict[UUID, str]:
    """Cards whose name holds `q` only once accents are put aside, each with its plain name."""
    typed, part = straight(q).lower(), plain(q)
    if not part.strip():
        return {}
    return {
        oracle_id: plain(name)
        for oracle_id, name in _accented(conn)
        if part in plain(name) and typed not in name.lower()
    }
