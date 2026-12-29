"""Trades between friends. Signed in only; the user comes from `CurrentUser` alone.

"Give" and "get" are always as the caller sees them. An offer can be seen and answered by its two
players only, and only while they are friends. Collections change once both confirm the swap.
"""

from __future__ import annotations

from collections.abc import Callable
from decimal import Decimal
from typing import Annotated, Any, Self
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictBool, model_validator

from app.api.account import CurrentUser
from app.api.friends import USERNAME
from app.api.inventory import OwnedEntry
from app.api.limits import free_rate_limit, require_https
from app.db import get_pool
from app.services import inventory as inv
from app.services import trades

router = APIRouter(
    prefix="/api/trades",
    tags=["trades"],
    dependencies=[Depends(require_https), Depends(free_rate_limit)],
)

MAX_CARDS = 50  # different entries on one side


class TradeCopies(OwnedEntry):
    quantity: Annotated[int, Field(ge=1, le=inv.MAX_QUANTITY)] = 1


Side = Annotated[list[TradeCopies], Field(max_length=MAX_CARDS)]


class OfferRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    give: Side
    get: Side
    cash_usd: Annotated[Decimal, Field(ge=0, le=100_000, decimal_places=2)] = Decimal(0)
    cash_from_you: StrictBool = True

    @model_validator(mode="after")
    def something_once(self) -> Self:
        if not self.give and not self.get:
            raise ValueError("choose at least one card")
        for side in (self.give, self.get):
            if len({_key(i) for i in side}) < len(side):
                raise ValueError("name each entry once, with its number of copies")
        return self


class NewOffer(OfferRequest):
    username: Annotated[str, Field(pattern=USERNAME)]


class ChangedOffer(OfferRequest):
    revision: int  # the one you are looking at


class SeenOffer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: int


def _key(entry: TradeCopies) -> inv.CopyKey:
    return inv.CopyKey(entry.scryfall_id, entry.finish, entry.condition, entry.language)


def _offer(body: OfferRequest) -> trades.Offer:
    return trades.Offer(
        [(_key(i), i.quantity) for i in body.give],
        [(_key(i), i.quantity) for i in body.get],
        body.cash_usd,
        body.cash_from_you,
    )


def _run(act: Callable[..., Any], *args: Any) -> Any:
    try:
        with get_pool().connection() as conn:  # one transaction: all of it or nothing
            return act(conn, *args)
    except inv.InventoryError as exc:
        raise HTTPException(exc.status, exc.message) from None


@router.get("")
def list_trades(user: CurrentUser) -> dict[str, Any]:
    """Your trades with your friends, those that await your answer first."""
    return {"trades": _run(trades.list_trades, user.id)}


@router.post("")
def send_offer(body: NewOffer, user: CurrentUser) -> dict[str, Any]:
    """Offer a friend a trade: cards of yours, cards of theirs, or both. Both of you must own what
    you would give. From a private collection nobody but its owner can choose (403)."""
    return _run(trades.send, user.id, body.username, _offer(body))


@router.post("/{trade_id}/change")
def change_offer(trade_id: UUID, body: ChangedOffer, user: CurrentUser) -> dict[str, Any]:
    """Change an open offer, yours or theirs; then it is their turn to answer. 409 if it is not the
    `revision` you were looking at."""
    return _run(trades.change, user.id, trade_id, body.revision, _offer(body))


@router.post("/{trade_id}/accept")
def accept_offer(trade_id: UUID, body: SeenOffer, user: CurrentUser) -> dict[str, Any]:
    """Accept an offer that awaits your answer. 409 if it changed, or if a card is gone. Its cards
    are set aside for it; neither collection changes yet."""
    return _run(trades.accept, user.id, trade_id, body.revision)


@router.post("/{trade_id}/confirm")
def confirm_swap(trade_id: UUID, body: SeenOffer, user: CurrentUser) -> dict[str, Any]:
    """Say that you have met and traded. When both of you have, the cards change collections, all
    together or not at all (409 if one is gone)."""
    return _run(trades.confirm, user.id, trade_id, body.revision)


@router.post("/{trade_id}/end")
def end_offer(trade_id: UUID, user: CurrentUser) -> dict[str, Any]:
    """Decline an offer, take back your own, or call off an accepted trade."""
    return _run(trades.end, user.id, trade_id)
