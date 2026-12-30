"""Collection routes (Phase 4c). Signed in only; the user comes from `CurrentUser` alone.

Request bodies name a printing by `scryfall_id`, or by `set` and `number` ("C21", "263"),
never by user: there is no user field to send, so there is nothing to spoof.
"""

from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal, Self
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from starlette.concurrency import run_in_threadpool

from app.api import cards
from app.api.account import CurrentUser
from app.api.limits import free_rate_limit, require_https
from app.core import collection_csv
from app.db import get_pool
from app.services import dashboard as dash
from app.services import inventory as inv
from app.services.collection_import import Mode, Prices, import_collection
from app.services.sets import suggest_sets
from app.services.suggestions import suggest_names

router = APIRouter(
    prefix="/api/inventory",
    tags=["inventory"],
    dependencies=[Depends(require_https), Depends(free_rate_limit)],
)


# What one copy cost, in USD.
Price = Annotated[Decimal, Field(ge=0, le=collection_csv.MAX_PRICE, decimal_places=2)]


class EntryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a stray "user_id" field is an error, not ignored

    scryfall_id: UUID | None = None
    set: Annotated[str | None, Field(min_length=2, max_length=8, pattern=r"^\w+$")] = None
    number: Annotated[str | None, Field(min_length=1, max_length=16)] = None
    finish: inv.Finish = "nonfoil"
    condition: inv.Condition = "NM"
    language: inv.Language = "en"

    @model_validator(mode="after")
    def one_way_to_name_the_printing(self) -> Self:
        by_id = self.scryfall_id is not None
        by_code = self.set is not None and self.number is not None
        half_a_code = (self.set is None) != (self.number is None)
        if half_a_code or by_id == by_code:
            raise ValueError("give either scryfall_id, or both set and number")
        return self


class CopyRequest(EntryRequest):
    quantity: Annotated[int, Field(ge=1, le=1000)] = 1


class AddRequest(CopyRequest):
    paid_each: Price | None = None  # leave out for a card from a pack


class PriceRequest(EntryRequest):
    paid_each: Price | None  # required; null: from a pack


class OwnedEntry(BaseModel):
    """An entry as the collection lists it, so every part is required."""

    model_config = ConfigDict(extra="forbid")

    scryfall_id: UUID
    finish: inv.Finish
    condition: inv.Condition
    language: inv.Language


class DeleteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entries: Annotated[list[OwnedEntry], Field(min_length=1, max_length=1000)]


NamesOf = Annotated[Literal["cards", "sets"], Query(description="whose names: cards or sets")]
SUGGEST = {"cards": suggest_names, "sets": suggest_sets}


def _run(fn, *args) -> Any:
    try:
        with get_pool().connection() as conn:
            return fn(conn, *args)
    except inv.InventoryError as exc:
        raise HTTPException(exc.status, exc.message) from None


def _key(conn, body: EntryRequest) -> inv.CopyKey:
    printing = inv.find_printing(
        conn, scryfall_id=body.scryfall_id, set_code=body.set, number=body.number
    )
    return inv.CopyKey(printing["scryfall_id"], body.finish, body.condition, body.language)


def _listing(
    q: Annotated[str | None, Query(max_length=100)] = None,
    text: cards.TEXT = None,
    fmt: cards.FMT = None,
    identity: cards.IDENTITY = None,
    identity_all: cards.ALL_COLORS = False,
    type_line: cards.TYPE = None,
    min_cmc: cards.MIN_CMC = None,
    max_cmc: cards.MAX_CMC = None,
    min_price: cards.MIN_PRICE = None,
    max_price: cards.MAX_PRICE = None,
    rarity: cards.RARITY = None,
    set_code: cards.SET = None,
    finish: inv.Finish | None = None,
    condition: inv.Condition | None = None,
    extras: Annotated[bool, Query(description="only cards with two copies or more")] = False,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0, le=1_000_000)] = 0,
    sort: Annotated[str, Query(description=", ".join(inv.SORTS))] = "name_asc",
) -> dict[str, Any]:
    """Which part of a collection is asked for, and in which order."""
    if sort not in inv.SORTS:
        raise HTTPException(422, "unknown sort")
    if rarity and rarity not in cards.RARITIES:
        raise HTTPException(422, f"Unknown rarity; use one of: {', '.join(cards.RARITIES)}.")
    where, values = cards.card_filters(
        None,
        text,
        fmt,
        identity,
        type_line,
        max_cmc,
        None,
        None,
        printings=False,
        identity_all=identity_all,
        min_cmc=min_cmc,
    )
    filters = inv.Filters(
        where, values, rarity, finish, condition, min_price, max_price, extras, in_set=set_code
    )
    return {"q": q, "filters": filters, "limit": limit, "offset": offset, "sort": sort}


Listing = Annotated[dict[str, Any], Depends(_listing)]


@router.get("")
def list_collection(user: CurrentUser, listing: Listing) -> dict[str, Any]:
    """Your collection, one page at a time in the order you choose, with totals over all of it.
    The filters are the card listing's, except that rarity and price are those of your copy."""
    return _run(lambda c: inv.list_collection(c, user.id, **listing))


@router.get("/names")
def names(user: CurrentUser, q: cards.PART, of: NamesOf = "cards") -> dict[str, Any]:
    """Up to 8 names of cards you own, or of their sets, to offer while typing, the likeliest
    first."""
    return {"names": _run(SUGGEST[of], q, user.id)}


@router.post("/add")
def add(user: CurrentUser, body: AddRequest) -> dict[str, Any]:
    """Add copies of a printing, with `paid_each` in USD for single purchases. Without it they count
    as cards of a pack: 1/15 of $6. Returns how many of that entry you now own."""

    def go(conn) -> dict[str, Any]:
        key = _key(conn, body)
        owned = inv.add_copies(conn, user.id, key, body.quantity, body.paid_each)
        return {"scryfall_id": str(key.scryfall_id), "quantity": owned}

    return _run(go)


@router.post("/remove")
def remove(user: CurrentUser, body: CopyRequest) -> dict[str, Any]:
    """Remove copies. Removing more than you own is refused; reaching 0 deletes the entry."""

    def go(conn) -> dict[str, Any]:
        key = _key(conn, body)
        left = inv.remove_copies(conn, user.id, key, body.quantity)
        return {"scryfall_id": str(key.scryfall_id), "quantity": left}

    return _run(go)


@router.post("/delete")
def delete_entries(user: CurrentUser, body: DeleteRequest) -> dict[str, Any]:
    """Delete up to 1,000 entries with all their copies, all at once or not at all. Entries you
    do not own are passed over, so sending the same list twice is harmless."""
    keys = [inv.CopyKey(e.scryfall_id, e.finish, e.condition, e.language) for e in body.entries]
    return {"deleted_entries": _run(lambda c: inv.delete_entries(c, user.id, keys))}


@router.post("/price")
def price(user: CurrentUser, body: PriceRequest) -> dict[str, Any]:
    """Set what each copy of an entry you own cost, in USD. `null`: they came from a pack."""

    def go(conn) -> dict[str, Any]:
        key = _key(conn, body)
        copies = inv.set_price(conn, user.id, key, body.paid_each)
        return {"scryfall_id": str(key.scryfall_id), "quantity": copies}

    return _run(go)


@router.post("/price/clear")
def clear_prices(
    user: CurrentUser,
    confirm: Annotated[str, Query(description='Must be "all-prices"')],
) -> dict[str, Any]:
    """Count every card you own as from a pack, forgetting the prices of single purchases.
    Cannot be undone; needs ?confirm=all-prices."""
    if confirm != "all-prices":
        raise HTTPException(400, "Add ?confirm=all-prices to forget what every card cost.")
    return {"changed_entries": _run(lambda c: inv.clear_prices(c, user.id))}


@router.get("/dashboard")
def dashboard(user: CurrentUser) -> dict[str, Any]:
    """Everything about your collection's value at once: every recorded day (one that was not is
    absent, never guessed), today's totals and averages, the value divided eight ways, how
    concentrated it is, the most valuable cards, and the best and worst buys."""
    return _run(lambda c: dash.dashboard(c, user.id))


@router.get("/movers")
def movers(user: CurrentUser, days: Literal["7", "30", "90", "365"] = "7") -> dict[str, Any]:
    """Your cards whose price rose and fell the most over about a week, a month or a year."""
    return _run(lambda c: dash.movers(c, user.id, int(days)))


@router.get("/cards/{oracle_id}")
def card(user: CurrentUser, oracle_id: UUID) -> dict[str, Any]:
    """Every copy you own of one card, across its printings."""
    return _run(lambda c: inv.card_holdings(c, user.id, oracle_id))


@router.delete("")
def delete_all(
    user: CurrentUser,
    confirm: Annotated[str, Query(description='Must be "everything"')],
) -> dict[str, Any]:
    """Delete your whole collection. Cannot be undone; needs ?confirm=everything."""
    if confirm != "everything":
        raise HTTPException(400, "Add ?confirm=everything to delete your whole collection.")
    return {"deleted_entries": _run(lambda c: inv.delete_collection(c, user.id))}


@router.get(
    "/export",
    response_class=Response,
    responses={200: {"content": {"text/csv": {"schema": {"type": "string"}}}}},
)
def export_csv(user: CurrentUser) -> Response:
    """Download your whole collection as a CSV. Importing the file back changes nothing."""
    rows = _run(lambda c: inv.export_rows(c, user.id))
    filename = f"mtg_collection_{datetime.now(UTC):%Y_%m_%d}.csv"
    return Response(
        collection_csv.write_collection_csv(rows),
        media_type="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",  # private data: no browser or proxy keeps a copy
        },
    )


_CSV_BODY = {
    "requestBody": {
        "required": True,
        "content": {"text/csv": {"schema": {"type": "string"}}},
        "description": "The CSV file's contents, as the request body (UTF-8).",
    }
}


async def _read_capped(request: Request) -> bytes:
    """The body, refused once it passes the size cap (before reading it all, when the
    client says its size)."""
    cap = collection_csv.MAX_IMPORT_BYTES
    too_big = HTTPException(413, f"The file is larger than {cap // 1_000_000} MB.")
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > cap:
        raise too_big
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > cap:
            raise too_big
    return bytes(data)


@router.post("/import", openapi_extra=_CSV_BODY)
async def import_csv(
    user: CurrentUser,
    request: Request,
    mode: Mode = "replace",
    prices: Prices = "auto",
    dry_run: bool = True,
) -> dict[str, Any]:
    """Import a collection CSV (ManaBox, Moxfield, Deckbox, Archidekt or your own sheet).

    Send the file's text as the body. By default this is a **preview** (`dry_run=true`):
    it reports what would be imported, what would change, and every row it cannot use with
    the reason, and writes nothing. Send `dry_run=false` to apply it.

    `mode=replace` (default) makes your collection exactly what the file says, so the same
    export imported twice changes nothing. `mode=add` adds the file's copies to what you
    have. Either way it is all or nothing.

    `prices=pack` counts the cards as from packs, whatever prices the file has; `prices=file`
    records its prices in USD. A price in another currency, or one that is not a number, is then
    listed in `unused_prices` and the card imported without it. The default, `auto`, reads the
    prices of a file exported from here only. Where prices are not read, `replace` keeps the
    ones you already have.
    """
    data = await _read_capped(request)

    def go() -> dict[str, Any]:  # parsing and the database work run off the event loop
        try:
            parsed = collection_csv.parse_collection_csv(collection_csv.decode(data))
        except collection_csv.ImportFileError as exc:
            raise HTTPException(422, str(exc)) from None
        return _run(
            lambda c: import_collection(
                c, user.id, parsed, mode=mode, prices=prices, dry_run=dry_run
            )
        )

    return await run_in_threadpool(go)
