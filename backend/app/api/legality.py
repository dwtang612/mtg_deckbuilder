"""Legality by format: a card's current status in every format, and the history of changes
(bans, unbans, restrictions, rotations) recorded by the `cards_legality_changes` trigger
since 2026-12-20. Free and read-only, like card search."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.cards import FORMATS
from app.api.limits import free_rate_limit
from app.db import get_pool

router = APIRouter(tags=["legality"], dependencies=[Depends(free_rate_limit)])

STATUSES = ("legal", "restricted", "banned", "not_legal")


@router.get("/api/cards/{oracle_id}/legality")
def card_legality(oracle_id: UUID) -> dict[str, Any]:
    """Today's status in every format Scryfall lists, and every recorded change, newest
    first (at most 200)."""
    with get_pool().connection() as conn:
        card = conn.execute(
            "SELECT name, legalities FROM cards WHERE oracle_id = %s", (oracle_id,)
        ).fetchone()
        if card is None:
            raise HTTPException(404, "No card with that oracle_id.")
        changes = conn.execute(
            """
            SELECT format, old_status, new_status, changed_at FROM legality_changes
            WHERE oracle_id = %s ORDER BY changed_at DESC, id DESC LIMIT 200
            """,
            (oracle_id,),
        ).fetchall()
    return {
        "oracle_id": str(oracle_id),
        "name": card["name"],
        "current": dict(sorted(card["legalities"].items())),
        "changes": [_change(r) for r in changes],
    }


@router.get("/api/legality/changes")
def recent_changes(
    fmt: Annotated[str | None, Query(alias="format", description="one format, e.g. modern")] = None,
    days: Annotated[int, Query(ge=1, le=366)] = 30,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
) -> dict[str, Any]:
    """Recent changes across all cards, newest first: what was banned, unbanned, restricted
    or rotated in the last `days` days."""
    if fmt is not None and fmt not in FORMATS:
        raise HTTPException(422, "Unknown format name.")  # never repeats the input
    since = datetime.now(UTC) - timedelta(days=days)
    with get_pool().connection() as conn:
        rows = conn.execute(
            """
            SELECT l.oracle_id::text, c.name, l.format, l.old_status, l.new_status, l.changed_at
            FROM legality_changes l JOIN cards c USING (oracle_id)
            WHERE l.changed_at >= %(since)s
              AND (%(fmt)s::text IS NULL OR l.format = %(fmt)s)
            ORDER BY l.changed_at DESC, l.id DESC
            LIMIT %(limit)s
            """,
            {"since": since, "fmt": fmt, "limit": limit},
        ).fetchall()
    return {
        "since": since.isoformat(),
        "changes": [{"oracle_id": r["oracle_id"], "name": r["name"]} | _change(r) for r in rows],
    }


def _change(r: dict[str, Any]) -> dict[str, Any]:
    return {
        "format": r["format"],
        "old_status": r["old_status"],
        "new_status": r["new_status"],
        "changed_at": r["changed_at"].isoformat(),
    }
