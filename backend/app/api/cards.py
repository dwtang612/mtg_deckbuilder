"""Read-only card browsing for the dev page: plain SQL filters (no ranking by text).

`/api/cards` lists cards (one row per Oracle card); `/api/cards/printings` lists every paper
printing of the matching cards, with the same filters, so reprints show as separate rows.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.limits import free_rate_limit
from app.db import get_pool
from app.services.search import escape_like

router = APIRouter(prefix="/api/cards", tags=["cards"], dependencies=[Depends(free_rate_limit)])

COLORS = set("WUBRG")
# Whitelisted sort keys -> ORDER BY fragments. User input never reaches SQL directly.
# Every option ends in a unique tiebreaker so OFFSET pages never repeat or skip cards.
SORTS = {
    "popular": "edhrec_rank ASC NULLS LAST, name, oracle_id",
    "name": "name ASC, oracle_id",
    "price_asc": "prices_usd ASC NULLS LAST, edhrec_rank ASC NULLS LAST, oracle_id",
    "price_desc": "prices_usd DESC NULLS LAST, edhrec_rank ASC NULLS LAST, oracle_id",
    "cmc_asc": "cmc ASC, edhrec_rank ASC NULLS LAST, oracle_id",
    "cmc_desc": "cmc DESC, edhrec_rank ASC NULLS LAST, oracle_id",
}

# The same sort keys for printings: card order first, then newest printing first.
# The price of a printing is its cheapest finish (as for cards); LEAST skips NULL prices.
PRINTING_PRICE = "LEAST(p.usd, p.usd_foil, p.usd_etched)"
_NEWEST = "p.released_at DESC NULLS LAST, p.set_code, p.collector_number, p.scryfall_id"
PRINTING_SORTS = {
    "popular": f"c.edhrec_rank ASC NULLS LAST, c.name, c.oracle_id, {_NEWEST}",
    "name": f"c.name ASC, c.oracle_id, {_NEWEST}",
    "price_asc": f"{PRINTING_PRICE} ASC NULLS LAST, c.edhrec_rank ASC NULLS LAST, {_NEWEST}",
    "price_desc": f"{PRINTING_PRICE} DESC NULLS LAST, c.edhrec_rank ASC NULLS LAST, {_NEWEST}",
    "cmc_asc": f"c.cmc ASC, c.edhrec_rank ASC NULLS LAST, c.oracle_id, {_NEWEST}",
    "cmc_desc": f"c.cmc DESC, c.edhrec_rank ASC NULLS LAST, c.oracle_id, {_NEWEST}",
}

FORMATS = {
    "standard", "pioneer", "modern", "legacy", "vintage", "commander",
    "pauper", "historic", "brawl", "oathbreaker", "timeless", "premodern",
}  # fmt: skip


Q = Annotated[str | None, Query(max_length=100, description="name contains")]
TEXT = Annotated[str | None, Query(max_length=100, description="oracle text contains")]
FMT = Annotated[str | None, Query(alias="format")]
IDENTITY = Annotated[
    str | None, Query(max_length=5, description="commander color identity, e.g. UB")
]
TYPE = Annotated[str | None, Query(alias="type", max_length=50)]
MAX_CMC = Annotated[float | None, Query(ge=0, le=20)]
MAX_PRICE = Annotated[float | None, Query(ge=0)]
LIMIT = Annotated[int, Query(ge=1, le=120)]
OFFSET = Annotated[int, Query(ge=0)]
SORT = Annotated[str, Query(description=", ".join(SORTS))]
RARITY = Annotated[str | None, Query(description="common, uncommon, rare, mythic or special")]
RARITIES = ("common", "uncommon", "rare", "mythic", "special")


def _filters(
    q: str | None,
    text: str | None,
    fmt: str | None,
    identity: str | None,
    type_line: str | None,
    max_cmc: float | None,
    max_price: float | None,
    rarity: str | None,
    price_column: str,
    rarity_sql: str,
) -> tuple[list[str], dict[str, Any]]:
    """WHERE fragments (fixed text only) and their bound values, shared by both listings."""
    where: list[str] = []
    params: dict[str, Any] = {}
    if q:
        where.append(
            r"(name ILIKE %(q)s ESCAPE '\' OR EXISTS "
            r"(SELECT 1 FROM unnest(face_names) f WHERE f ILIKE %(q)s ESCAPE '\'))"
        )
        params["q"] = f"%{escape_like(q)}%"
    if text:
        where.append(r"oracle_text ILIKE %(text)s ESCAPE '\'")
        params["text"] = f"%{escape_like(text)}%"
    if fmt:
        if fmt not in FORMATS:
            raise HTTPException(422, "Unknown format name.")  # never repeats the input
        # restricted cards are playable (one copy), as everywhere else in the app
        where.append("legalities ->> %(fmt)s IN ('legal', 'restricted')")
        params["fmt"] = fmt
    if identity is not None:
        colors = sorted(set(identity.upper()))
        if not set(colors) <= COLORS:
            raise HTTPException(422, "identity must use only W, U, B, R, G")
        where.append("color_identity <@ %(identity)s::text[]")
        params["identity"] = colors
    if type_line:
        where.append(r"type_line ILIKE %(type_line)s ESCAPE '\'")
        params["type_line"] = f"%{escape_like(type_line)}%"
    if max_cmc is not None:
        where.append("cmc <= %(max_cmc)s")
        params["max_cmc"] = Decimal(str(max_cmc))
    if max_price is not None:
        where.append(f"{price_column} <= %(max_price)s")  # price_column: a constant above
        params["max_price"] = Decimal(str(max_price))
    if rarity:
        if rarity not in RARITIES:
            raise HTTPException(422, f"Unknown rarity; use one of: {', '.join(RARITIES)}.")
        where.append(rarity_sql)  # rarity_sql: a constant from the route
        params["rarity"] = rarity
    return where, params


@router.get("")
def list_cards(
    q: Q = None,
    text: TEXT = None,
    fmt: FMT = None,
    identity: IDENTITY = None,
    type_line: TYPE = None,
    max_cmc: MAX_CMC = None,
    max_price: MAX_PRICE = None,
    rarity: RARITY = None,
    limit: LIMIT = 60,
    offset: OFFSET = 0,
    sort: SORT = "popular",
) -> dict[str, Any]:
    if sort not in SORTS:
        raise HTTPException(422, f"Unknown sort; use one of: {', '.join(SORTS)}.")
    where, params = _filters(
        q, text, fmt, identity, type_line, max_cmc, max_price, rarity,
        price_column="prices_usd",
        # a card matches if any of its printings has that rarity
        rarity_sql="EXISTS (SELECT 1 FROM printings pr"
        " WHERE pr.oracle_id = cards.oracle_id AND pr.rarity = %(rarity)s)",
    )  # fmt: skip
    params |= {"limit": limit, "offset": offset}
    where_sql = ("WHERE " + " AND ".join(where)) if where else ""
    # Speed: pick the page's ids from narrow rows first, then read full details for those
    # rows only, and count separately. Counting with a window function over the full rows
    # made Postgres write every matching row to disk on each request (seconds on Supabase).
    count_sql = f"SELECT count(*) AS total FROM cards {where_sql}"
    page_sql = f"""
        WITH page AS (
            SELECT oracle_id FROM cards {where_sql}
            ORDER BY {SORTS[sort]}
            LIMIT %(limit)s OFFSET %(offset)s
        )
        SELECT oracle_id::text, name, layout, mana_cost, cmc, type_line, oracle_text,
               color_identity, legalities, game_changer, edhrec_rank, prices_usd,
               image_uris, scryfall_uri
        FROM page JOIN cards USING (oracle_id)
        ORDER BY {SORTS[sort]}
    """  # where_sql is built only from fixed fragments; values are bound parameters

    with get_pool().connection() as conn:
        rows = conn.execute(page_sql, params).fetchall()
        total = _total(conn, count_sql, params, offset, len(rows), limit)
    return {"total": total, "cards": [_shape(r) for r in rows]}


@router.get("/printings")
def list_printings(
    q: Q = None,
    text: TEXT = None,
    fmt: FMT = None,
    identity: IDENTITY = None,
    type_line: TYPE = None,
    max_cmc: MAX_CMC = None,
    max_price: MAX_PRICE = None,
    rarity: RARITY = None,
    limit: LIMIT = 60,
    offset: OFFSET = 0,
    sort: SORT = "popular",
) -> dict[str, Any]:
    """Every paper printing of the matching cards: reprints are separate rows, each with its
    set, collector number, rarity and own price (its cheapest finish). Card filters apply to
    the card; `max_price` applies to the printing."""
    if sort not in PRINTING_SORTS:
        raise HTTPException(422, f"Unknown sort; use one of: {', '.join(PRINTING_SORTS)}.")
    where, params = _filters(
        q, text, fmt, identity, type_line, max_cmc, max_price, rarity,
        price_column=PRINTING_PRICE, rarity_sql="p.rarity = %(rarity)s",
    )  # fmt: skip
    params |= {"limit": limit, "offset": offset}
    where_sql = ("WHERE " + " AND ".join(where)) if where else ""
    # Same shape as list_cards: narrow page of ids, then details for those rows only.
    joined = f"FROM printings p JOIN cards c USING (oracle_id) {where_sql}"
    count_sql = f"SELECT count(*) AS total {joined}"
    page_sql = f"""
        WITH page AS (
            SELECT p.scryfall_id {joined}
            ORDER BY {PRINTING_SORTS[sort]}
            LIMIT %(limit)s OFFSET %(offset)s
        )
        SELECT c.oracle_id::text, c.name, c.layout, c.mana_cost, c.cmc, c.type_line,
               c.oracle_text, c.color_identity, c.legalities, c.game_changer, c.edhrec_rank,
               {PRINTING_PRICE} AS prices_usd, c.scryfall_uri,
               COALESCE(p.image_uris, c.image_uris) AS image_uris,
               p.scryfall_id::text, p.set_code, p.set_name, p.collector_number, p.rarity,
               p.released_at, p.usd, p.usd_foil, p.usd_etched
        FROM page JOIN printings p USING (scryfall_id) JOIN cards c USING (oracle_id)
        ORDER BY {PRINTING_SORTS[sort]}
    """  # where_sql is built only from fixed fragments; values are bound parameters

    with get_pool().connection() as conn:
        rows = conn.execute(page_sql, params).fetchall()
        total = _total(conn, count_sql, params, offset, len(rows), limit)
    return {"total": total, "printings": [_shape_printing(r) for r in rows]}


def _total(
    conn: Any, count_sql: str, params: dict[str, Any], offset: int, got: int, limit: int
) -> int:
    """How many rows match. A short page already tells us (unless it is empty past the
    end), which saves the count query on small result sets."""
    if 0 < got < limit or (got == 0 and offset == 0):
        return offset + got
    return conn.execute(count_sql, params).fetchone()["total"]


@router.get("/stats")
def stats() -> dict[str, Any]:
    with get_pool().connection() as conn:
        row = conn.execute(
            """
            SELECT count(*) AS cards,
                   (SELECT max(finished_at) FROM sync_runs WHERE status = 'success') AS last_sync
            FROM cards
            """
        ).fetchone()
    return row


def _shape(r: dict[str, Any]) -> dict[str, Any]:
    images = r["image_uris"] or {}
    faces = images.get("faces") or [images]
    return {
        "oracle_id": r["oracle_id"],
        "name": r["name"],
        "layout": r["layout"],
        "mana_cost": r["mana_cost"],
        "cmc": float(r["cmc"]),
        "type_line": r["type_line"],
        "oracle_text": r["oracle_text"],
        "color_identity": r["color_identity"],
        "legal_in": sorted(k for k, v in r["legalities"].items() if v in ("legal", "restricted")),
        "game_changer": r["game_changer"],
        "edhrec_rank": r["edhrec_rank"],
        "price_usd": float(r["prices_usd"]) if r["prices_usd"] is not None else None,
        # small (146x204) for grid thumbnails, normal (488x680) for the detail view
        "thumbs": [f.get("small") or f.get("normal") for f in faces if f],
        "images": [f.get("normal") or f.get("small") for f in faces if f],
        "scryfall_uri": r["scryfall_uri"],
    }


def _price(value: Any) -> float | None:
    return float(value) if value is not None else None


def _shape_printing(r: dict[str, Any]) -> dict[str, Any]:
    """A card row (same fields as /api/cards, with this printing's price and images) plus
    the printing's own details."""
    return _shape(r) | {
        "scryfall_id": r["scryfall_id"],
        "set_code": r["set_code"].upper(),
        "set_name": r["set_name"],
        "collector_number": r["collector_number"],
        "rarity": r["rarity"],
        "released_at": r["released_at"].isoformat() if r["released_at"] else None,
        "prices": {k: _price(r[k]) for k in ("usd", "usd_foil", "usd_etched")},
    }
