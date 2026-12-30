"""Read-only card browsing for the dev page: plain SQL filters (no ranking by text).

`/api/cards` lists cards (one row per Oracle card); `/api/cards/printings` lists every paper
printing of the matching cards, with the same filters, so reprints show as separate rows.

Speed (2026-12-20): filters, sorts and counts run on the slim `browse_cards` and
`browse_printings` views (db/schema.sql), a few MB that stay in the database's memory, with
indexes for the default sort and trigram indexes for "contains" searches. Only the rows on
the page are then read from `cards` and `printings`, by primary key. A search that is also a
set code (one index lookup tells) finds that set's cards as well as matching names. Answers
are kept for an hour in memory: card data changes once a day.
"""

from __future__ import annotations

import threading
import time
from collections import OrderedDict
from decimal import Decimal
from typing import Annotated, Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Security
from fastapi.security import HTTPAuthorizationCredentials

from app.api.account import current_user, sign_in_docs
from app.api.limits import free_rate_limit, require_https
from app.core.search_text import straight, words
from app.core.set_code import read_set_code
from app.db import get_pool
from app.services.accents import accented_matches
from app.services.search import escape_like
from app.services.sets import find_sets
from app.services.suggestions import suggest_names

router = APIRouter(prefix="/api/cards", tags=["cards"], dependencies=[Depends(free_rate_limit)])

COLORS = set("WUBRG")
# Whitelisted sort keys -> ORDER BY fragments over browse_cards (c) and browse_printings (p).
# User input never reaches SQL directly. Every option ends in a unique tiebreaker so OFFSET
# pages never repeat or skip rows.
SORTS = {
    "popular": "c.edhrec_rank ASC NULLS LAST, c.name, c.oracle_id",
    "name": "c.name ASC, c.oracle_id",
    "name_desc": "c.name DESC, c.oracle_id",
    "price_asc": "c.prices_usd ASC NULLS LAST, c.edhrec_rank ASC NULLS LAST, c.oracle_id",
    "price_desc": "c.prices_usd DESC NULLS LAST, c.edhrec_rank ASC NULLS LAST, c.oracle_id",
    "cmc_asc": "c.cmc ASC, c.edhrec_rank ASC NULLS LAST, c.oracle_id",
    "cmc_desc": "c.cmc DESC, c.edhrec_rank ASC NULLS LAST, c.oracle_id",
}

# The same sort keys for printings: card order first, then newest printing first.
# p.price is the printing's cheapest finish (computed in browse_printings).
_NEWEST = "p.released_at DESC NULLS LAST, p.set_code, p.collector_number, p.scryfall_id"
_POPULAR = f"c.edhrec_rank ASC NULLS LAST, c.name, c.oracle_id, {_NEWEST}"
_RARITY = "array_position(ARRAY['common','uncommon','rare','mythic','special'], p.rarity)"
# "7", "51a" and "263" in counting order: the first number in the text, then the text itself.
_NUMBER = "substring(p.collector_number FROM '[0-9]+')::numeric"
PRINTING_SORTS = {
    "popular": _POPULAR,
    "name": f"c.name ASC, c.oracle_id, {_NEWEST}",
    "name_desc": f"c.name DESC, c.oracle_id, {_NEWEST}",
    "type_asc": f"c.type_line ASC, {_POPULAR}",
    "type_desc": f"c.type_line DESC, {_POPULAR}",
    "rarity_asc": f"{_RARITY} ASC NULLS LAST, {_POPULAR}",
    "rarity_desc": f"{_RARITY} DESC NULLS LAST, {_POPULAR}",
    "set_asc": f"n.set_name ASC, p.set_code, {_NUMBER} NULLS LAST, p.collector_number",
    "set_desc": f"n.set_name DESC, p.set_code, {_NUMBER} NULLS LAST, p.collector_number",
    "code_asc": f"p.set_code ASC, {_NUMBER} ASC NULLS LAST, p.collector_number ASC",
    "code_desc": f"p.set_code DESC, {_NUMBER} DESC NULLS LAST, p.collector_number DESC",
    "newest": f"p.released_at DESC NULLS LAST, {_POPULAR}",  # sets shown early come first
    "price_asc": f"p.price ASC NULLS LAST, c.edhrec_rank ASC NULLS LAST, {_NEWEST}",
    "price_desc": f"p.price DESC NULLS LAST, c.edhrec_rank ASC NULLS LAST, {_NEWEST}",
    "cmc_asc": f"c.cmc ASC, c.edhrec_rank ASC NULLS LAST, c.oracle_id, {_NEWEST}",
    "cmc_desc": f"c.cmc DESC, c.edhrec_rank ASC NULLS LAST, c.oracle_id, {_NEWEST}",
}

# Set names are not in the slim view. This finds each set's name through the index on
# (set_code, collector_number), hopping from one set to the next (about 1,000 short lookups),
# instead of reading all of `printings`. Joined only when sorting by set name.
_SET_NAMES = """
    JOIN (
        WITH RECURSIVE codes(set_code) AS (
            (SELECT min(set_code) FROM printings)
            UNION ALL
            SELECT (SELECT min(p.set_code) FROM printings p WHERE p.set_code > codes.set_code)
            FROM codes WHERE codes.set_code IS NOT NULL
        )
        SELECT set_code,
               (SELECT p.set_name FROM printings p WHERE p.set_code = codes.set_code LIMIT 1)
                   AS set_name
        FROM codes WHERE set_code IS NOT NULL
    ) n ON n.set_code = p.set_code
"""

# Every format Scryfall lists (cards.legalities keys, checked 2026-12-20). The browser filter
# and the legality routes accept these only.
FORMATS = {
    "standard", "pioneer", "modern", "legacy", "vintage", "commander", "pauper",
    "historic", "timeless", "alchemy", "brawl", "standardbrawl", "competitivebrawl",
    "duel", "oathbreaker", "paupercommander", "predh", "premodern", "oldschool",
    "penny", "gladiator", "future", "tlr",
}  # fmt: skip
RARITIES = ("common", "uncommon", "rare", "mythic", "special")

Q = Annotated[
    str | None, Query(max_length=100, description="name contains, or set code: MUL, MUL 33")
]
PART = Annotated[str, Query(min_length=2, max_length=100, description="part of a card name")]
TEXT = Annotated[
    str | None,
    Query(
        max_length=100,
        description='rules text holds every word, in any order; "quotes" keep words together',
    ),
]
FMT = Annotated[str | None, Query(alias="format")]
IDENTITY = Annotated[
    str | None,
    Query(
        max_length=6,
        description="cards of only these colors, e.g. UB; add C for colorless ones too",
    ),
]
ALL_COLORS = Annotated[
    bool, Query(description="with identity: a card must have all of these colors, not just some")
]
TYPE = Annotated[
    str | None, Query(alias="type", max_length=50, description="type line, read as `text` is")
]
MIN_CMC = Annotated[float | None, Query(ge=0, le=20)]
MAX_CMC = Annotated[float | None, Query(ge=0, le=20)]
MIN_PRICE = Annotated[float | None, Query(ge=0)]
MAX_PRICE = Annotated[float | None, Query(ge=0)]
SET = Annotated[
    str | None,
    Query(
        alias="set",
        max_length=100,
        description="only cards of this set: its code, its name, or part of its name",
    ),
]
RARITY = Annotated[str | None, Query(description=", ".join(RARITIES))]
OWNED = Annotated[
    bool | None,
    Query(description="only cards you own (true) or do not own (false); needs sign-in"),
]
LIMIT = Annotated[int, Query(ge=1, le=120)]
OFFSET = Annotated[int, Query(ge=0)]
SORT = Annotated[str, Query(description=", ".join(SORTS))]


def _owner(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Security(sign_in_docs)],
    owned: OWNED = None,
) -> UUID | None:
    """Whose collection `owned` asks about: the caller's, from their token. Everything else here
    is open to everyone, and then no token is looked at."""
    if owned is None:
        return None
    require_https(request)
    return current_user(credentials).id


OWNER = Annotated[UUID | None, Depends(_owner)]


class ListingCache:
    """Answers kept for a while, newest used last; the oldest goes when full. Thread-safe
    (FastAPI runs these routes in a thread pool). Per server instance, emptied on restart."""

    def __init__(self, max_entries: int = 256, ttl_seconds: float = 3600) -> None:
        self._items: OrderedDict[tuple, tuple[float, dict[str, Any]]] = OrderedDict()
        self._max = max_entries
        self._ttl = ttl_seconds
        self._lock = threading.Lock()

    def get(self, key: tuple) -> dict[str, Any] | None:
        with self._lock:
            hit = self._items.get(key)
            if hit is None:
                return None
            stored_at, value = hit
            if time.monotonic() - stored_at > self._ttl:
                del self._items[key]
                return None
            self._items.move_to_end(key)
            return value

    def put(self, key: tuple, value: dict[str, Any]) -> None:
        with self._lock:
            self._items[key] = (time.monotonic(), value)
            self._items.move_to_end(key)
            while len(self._items) > self._max:
                self._items.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._items.clear()


listing_cache = ListingCache()
name_cache = ListingCache(max_entries=1024)  # its own, so typing never pushes out a listing


_NAME = r"c.name ILIKE %(q)s ESCAPE '\'"


def card_filters(
    q: str | None,
    text: str | None,
    fmt: str | None,
    identity: str | None,
    type_line: str | None,
    max_cmc: float | None,
    max_price: float | None,
    rarity: str | None,
    *,
    printings: bool,
    identity_all: bool = False,
    min_cmc: float | None = None,
    min_price: float | None = None,
    set_code: str | None = None,
    owned: bool | None = None,
) -> tuple[list[str], dict[str, Any]]:
    """WHERE fragments (fixed text only) and their bound values, shared by both listings and, for
    what describes a card, the collection.
    Card filters apply to the card (c); price and rarity to the printing (p) in the
    printings listing, and so does whether you own it. `set_code` and `owned` need their
    `sets` and `owner` added to the values."""
    where: list[str] = []
    params: dict[str, Any] = {}
    if q:
        # a card's full name holds every face name ("Fire // Ice"), checked on the data
        where.append(_NAME)
        params["q"] = f"%{escape_like(straight(q))}%"
    for key, column, typed in (
        ("text", "c.oracle_text", text),
        ("type_line", "c.type_line", type_line),
    ):
        # one condition per word, since the trigram indexes cannot answer ILIKE ALL
        for n, word in enumerate(words(typed or "")):
            where.append(rf"{column} ILIKE %({key}_{n})s ESCAPE '\'")
            params[f"{key}_{n}"] = f"%{escape_like(word)}%"
    if fmt:
        if fmt not in FORMATS:
            raise HTTPException(422, "Unknown format name.")  # never repeats the input
        where.append("c.playable @> ARRAY[%(fmt)s]::text[]")  # legal or restricted
        params["fmt"] = fmt
    if identity is not None:
        colors = sorted(set(identity.upper()))
        if not set(colors) <= COLORS | {"C"}:
            raise HTTPException(422, "identity must use only W, U, B, R, G and C")
        where.append("c.color_identity <@ %(identity)s::text[]")
        params["identity"] = colors  # a "C" matches no card's colors, so it does no harm here
        if colors and "C" not in colors:  # no letters at all also means colorless
            where.append("c.color_identity <> '{}'")
        if identity_all and (needed := [c for c in colors if c != "C"]):
            every = "c.color_identity @> %(identity_all)s::text[]"
            where.append(f"({every} OR c.color_identity = '{{}}')" if "C" in colors else every)
            params["identity_all"] = needed
    if min_cmc is not None:
        where.append("c.cmc >= %(min_cmc)s")
        params["min_cmc"] = Decimal(str(min_cmc))
    if max_cmc is not None:
        where.append("c.cmc <= %(max_cmc)s")
        params["max_cmc"] = Decimal(str(max_cmc))
    price = "p.price" if printings else "c.prices_usd"  # no price matches no limit
    if min_price is not None:
        where.append(f"{price} >= %(min_price)s")
        params["min_price"] = Decimal(str(min_price))
    if max_price is not None:
        where.append(f"{price} <= %(max_price)s")
        params["max_price"] = Decimal(str(max_price))
    if rarity:
        if rarity not in RARITIES:
            raise HTTPException(422, f"Unknown rarity; use one of: {', '.join(RARITIES)}.")
        # a card matches if any of its printings has that rarity
        where.append(
            "p.rarity = %(rarity)s" if printings else "c.rarities @> ARRAY[%(rarity)s]::text[]"
        )
        params["rarity"] = rarity
    if set_code:
        where.append(
            "p.set_code = ANY(%(sets)s::text[])"
            if printings
            else "c.oracle_id IN"
            " (SELECT s.oracle_id FROM browse_printings s WHERE s.set_code = ANY(%(sets)s::text[]))"
        )
        params["set_code"] = set_code.strip().lower()  # as typed; `find_sets` gives the sets
    if owned is not None:
        column = "p.scryfall_id" if printings else "c.oracle_id"
        where.append(
            f"{column} {'IN' if owned else 'NOT IN'} (SELECT {column.replace('c.', 'p.')}"
            " FROM inventory_items i JOIN printings p USING (scryfall_id)"
            " WHERE i.user_id = %(owner)s)"
        )
    return where, params


def _named(
    conn: psycopg.Connection, q: str | None, where: list[str], params: dict[str, Any], own: str
) -> list[str]:
    """The filters, with the name filter widened to names that match without their accents, and to a
    set's cards when `q` is a real set code. Any other search keeps the plain name filter, which the
    trigram index answers. `own` says which rows are in the set, given its `%(in_set)s` ids: fixed
    text, as everywhere here."""
    if not q:
        return where
    either = [_NAME]
    if accented := accented_matches(conn, q):
        either.append("c.oracle_id = ANY(%(accented)s::uuid[])")
        params["accented"] = list(accented)
    if _find_set(conn, q, params, own):
        either.append(own)
    return [f"({' OR '.join(either)})" if w == _NAME else w for w in where]


def _find_set(conn: psycopg.Connection, q: str, params: dict[str, Any], own: str) -> bool:
    """Whether `q` is a real set code; if so, `params` gets the ids of what it names."""
    read = read_set_code(q)
    if read is None:
        return False
    code, numbers = read
    if not conn.execute("SELECT 1 FROM printings WHERE set_code = %s LIMIT 1", (code,)).fetchone():
        return False
    found = conn.execute(
        """
        SELECT oracle_id, scryfall_id FROM browse_printings
        WHERE set_code = %(code)s
          AND (%(numbers)s::text[] IS NULL OR lower(collector_number) = ANY(%(numbers)s::text[]))
        """,
        {"code": code, "numbers": numbers},
    ).fetchall()
    column = "oracle_id" if own == _CARD_IN_SET else "scryfall_id"
    params["in_set"] = list({r[column] for r in found})
    return True


# Which rows are in the searched set.
_CARD_IN_SET = "c.oracle_id = ANY(%(in_set)s::uuid[])"
_PRINTING_IN_SET = "p.scryfall_id = ANY(%(in_set)s::uuid[])"


def _order(sorts: dict[str, str], sort: str, params: dict[str, Any], own: str) -> str:
    """In the default order a searched set's own cards come first: "mul" means the set MUL
    before Solemn Simulacrum. An order the player chose is kept exactly."""
    first = f"({own}) DESC, " if sort == "popular" and "in_set" in params else ""
    return first + sorts[sort]


@router.get("")
def list_cards(
    q: Q = None,
    text: TEXT = None,
    fmt: FMT = None,
    identity: IDENTITY = None,
    identity_all: ALL_COLORS = False,
    type_line: TYPE = None,
    min_cmc: MIN_CMC = None,
    max_cmc: MAX_CMC = None,
    min_price: MIN_PRICE = None,
    max_price: MAX_PRICE = None,
    rarity: RARITY = None,
    set_code: SET = None,
    owned: OWNED = None,
    owner: OWNER = None,
    limit: LIMIT = 60,
    offset: OFFSET = 0,
    sort: SORT = "popular",
) -> dict[str, Any]:
    if sort not in SORTS:
        raise HTTPException(422, f"Unknown sort; use one of: {', '.join(SORTS)}.")
    where, params = card_filters(
        q,
        text,
        fmt,
        identity,
        type_line,
        max_cmc,
        max_price,
        rarity,
        printings=False,
        identity_all=identity_all,
        min_cmc=min_cmc,
        min_price=min_price,
        set_code=set_code,
        owned=owned,
    )
    key = ("cards", _cache_key(params), sort, limit, offset)
    # What one player owns is neither kept for others nor for later, when it may have changed.
    if owned is None and (hit := listing_cache.get(key)) is not None:
        return hit

    params |= {"limit": limit, "offset": offset, "owner": owner}
    with get_pool().connection() as conn:
        if set_code:
            params["sets"] = find_sets(conn, set_code)
        where = _named(conn, q, where, params, _CARD_IN_SET)
        frm = "FROM browse_cards c " + (("WHERE " + " AND ".join(where)) if where else "")
        # frm and the sort are built only from fixed fragments; values are bound parameters
        order = _order(SORTS, sort, params, _CARD_IN_SET)
        ids_sql = f"SELECT c.oracle_id {frm} ORDER BY {order} LIMIT %(limit)s OFFSET %(offset)s"
        ids = [r["oracle_id"] for r in conn.execute(ids_sql, params).fetchall()]
        by_id = cards_by_id(conn, ids)
        total = _total(conn, f"SELECT count(*) AS total {frm}", params, offset, len(ids), limit)
    result = {"total": total, "cards": [by_id[i] for i in map(str, ids) if i in by_id]}
    if owned is None:
        listing_cache.put(key, result)
    return result


@router.get("/printings")
def list_printings(
    q: Q = None,
    text: TEXT = None,
    fmt: FMT = None,
    identity: IDENTITY = None,
    identity_all: ALL_COLORS = False,
    type_line: TYPE = None,
    min_cmc: MIN_CMC = None,
    max_cmc: MAX_CMC = None,
    min_price: MIN_PRICE = None,
    max_price: MAX_PRICE = None,
    rarity: RARITY = None,
    set_code: SET = None,
    owned: OWNED = None,
    owner: OWNER = None,
    limit: LIMIT = 60,
    offset: OFFSET = 0,
    sort: SORT = "popular",
) -> dict[str, Any]:
    """Every paper printing of the matching cards: reprints are separate rows, each with its
    set, collector number, rarity and own price (its cheapest finish). Card filters apply to
    the card; the price limits and `rarity` apply to the printing."""
    if sort not in PRINTING_SORTS:
        raise HTTPException(422, f"Unknown sort; use one of: {', '.join(PRINTING_SORTS)}.")
    where, params = card_filters(
        q,
        text,
        fmt,
        identity,
        type_line,
        max_cmc,
        max_price,
        rarity,
        printings=True,
        identity_all=identity_all,
        min_cmc=min_cmc,
        min_price=min_price,
        set_code=set_code,
        owned=owned,
    )
    key = ("printings", _cache_key(params), sort, limit, offset)
    # What one player owns is neither kept for others nor for later, when it may have changed.
    if owned is None and (hit := listing_cache.get(key)) is not None:
        return hit

    frm = "FROM browse_printings p JOIN browse_cards c USING (oracle_id) "
    set_names = _SET_NAMES if sort in ("set_asc", "set_desc") else ""
    params |= {"limit": limit, "offset": offset, "owner": owner}
    with get_pool().connection() as conn:
        if set_code:
            params["sets"] = find_sets(conn, set_code)
        where = _named(conn, q, where, params, _PRINTING_IN_SET)
        matching = ("WHERE " + " AND ".join(where)) if where else ""
        order = _order(PRINTING_SORTS, sort, params, _PRINTING_IN_SET)
        ids_sql = (
            f"SELECT p.scryfall_id {frm} {set_names} {matching} ORDER BY {order} "
            "LIMIT %(limit)s OFFSET %(offset)s"
        )
        ids = [r["scryfall_id"] for r in conn.execute(ids_sql, params).fetchall()]
        printings = printings_by_id(conn, ids)
        count_sql = f"SELECT count(*) AS total {frm} {matching}"
        total = _total(conn, count_sql, params, offset, len(ids), limit)
    result = {"total": total, "printings": printings}
    if owned is None:
        listing_cache.put(key, result)
    return result


def _cache_key(params: dict[str, Any]) -> tuple[tuple[str, str], ...]:
    """The filters as a hashable, order-free key (values as text: lists are unhashable)."""
    return tuple(sorted((k, str(v)) for k, v in params.items()))


def _total(
    conn: Any, count_sql: str, params: dict[str, Any], offset: int, got: int, limit: int
) -> int:
    """How many rows match. A short page already tells us (unless it is empty past the
    end), which saves the count query on small result sets."""
    if 0 < got < limit or (got == 0 and offset == 0):
        return offset + got
    return conn.execute(count_sql, params).fetchone()["total"]


@router.get("/names")
def names(q: PART) -> dict[str, Any]:
    """Up to 8 card names to offer while typing, the likeliest first."""
    key = (q.strip().lower(),)
    if (hit := name_cache.get(key)) is not None:
        return hit
    with get_pool().connection() as conn:
        result = {"names": suggest_names(conn, q)}
    name_cache.put(key, result)
    return result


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


def cards_by_id(conn: psycopg.Connection, oracle_ids: list[Any]) -> dict[str, dict[str, Any]]:
    """oracle_id -> the card as every listing shows it (rules, legality, price, images)."""
    rows = conn.execute(
        """
        SELECT oracle_id::text, name, layout, mana_cost, cmc, type_line, oracle_text,
               color_identity, legalities, game_changer, edhrec_rank, prices_usd, image_uris,
               scryfall_uri
        FROM cards WHERE oracle_id = ANY(%s::uuid[])
        """,
        (oracle_ids,),
    ).fetchall()
    return {r["oracle_id"]: _shape(r) for r in rows}


def printings_by_id(conn: psycopg.Connection, scryfall_ids: list[Any]) -> list[dict[str, Any]]:
    """These printings as the listing shows them, in the order given."""
    rows = conn.execute(
        """
        SELECT p.scryfall_id AS sid, c.oracle_id::text, c.name, c.layout, c.mana_cost,
               c.cmc, c.type_line, c.oracle_text, c.color_identity, c.legalities,
               c.game_changer, c.edhrec_rank, c.scryfall_uri,
               LEAST(p.usd, p.usd_foil, p.usd_etched) AS prices_usd,
               COALESCE(p.image_uris, c.image_uris) AS image_uris,
               p.scryfall_id::text, p.set_code, p.set_name, p.collector_number, p.rarity,
               p.released_at, p.usd, p.usd_foil, p.usd_etched
        FROM printings p JOIN cards c USING (oracle_id)
        WHERE p.scryfall_id = ANY(%s)
        """,
        (scryfall_ids,),
    ).fetchall()
    by_id = {r["sid"]: r for r in rows}
    return [_shape_printing(by_id[i]) for i in scryfall_ids if i in by_id]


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
        "legalities": dict(sorted(r["legalities"].items())),  # every format: today's status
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
