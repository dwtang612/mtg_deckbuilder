"""Trade offers: who sees and answers them, what may be offered, and how the cards change hands."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal

import pytest

from app.ingest.repository import refresh_browse, sync_printings, upsert_cards
from app.ingest.scryfall_mapping import map_card, map_printing
from app.services import swap, trades
from tests.fake_supabase import USER_ID
from tests.readable import Held, count, value
from tests.scryfall_samples import DELVER, SOL_RING, printing
from tests.test_account_api import client, supa  # noqa: F401

NAMES = ("Ann", "Ben", "Cat")
IDS = {n: f"00000000-0000-4000-8000-00000000000{i}" for i, n in enumerate(NAMES, 1)}
RING = printing(SOL_RING, "c21", "263", prices={"usd": "1.50", "usd_foil": "4.00"})
FLIP = printing(DELVER, "isd", "51", finishes=["nonfoil", "foil"], prices={"usd": "0.25"})
RARE = printing(SOL_RING, "lea", "270", prices={})  # no price today
GONE = "That offer is not there any more."


def copies(which: dict, quantity: int = 1, **change) -> dict:
    entry = {"finish": "nonfoil", "condition": "NM", "language": "en", **change}
    return {"scryfall_id": which["id"], "quantity": quantity, **entry}


@pytest.fixture
def ask(client, supa, conn):  # noqa: F811
    """ask("Ann", "/path", body) as Ann; without a body it is a GET. Ann owns 2 Sol Rings and the
    unpriced one, Ben 3 Delvers. The two are friends; Cat is nobody's."""
    upsert_cards(conn, [map_card(c) for c in (SOL_RING, DELVER)], {})
    sync_printings(conn, [map_printing(p) for p in (RING, FLIP, RARE)])
    refresh_browse(conn)
    for name, uid in IDS.items():
        conn.execute("INSERT INTO players (user_id, username) VALUES (%s, %s)", (uid, name))
    headers = {
        name: {"Authorization": f"Bearer {supa.token(sub=uid, email=f'{name}@example.com')}"}
        for name, uid in (IDS | {"Nameless": USER_ID}).items()
    }

    def run(who: str, path: str = "/api/trades", body: dict | None = None, expect: int = 200):
        if body is None:
            resp = client.get(path, headers=headers[who])
        else:
            resp = client.post(path, json=body, headers=headers[who])
        assert resp.status_code == expect, resp.text
        if path.startswith("/api/trades"):
            for private in ("paid", "77.31", "@example.com", *IDS.values()):
                assert private not in resp.text
        return resp.json() if expect == 200 else resp.json()["detail"]

    for who, which, quantity in (("Ann", RING, 2), ("Ann", RARE, 1), ("Ben", FLIP, 3)):
        run(who, "/api/inventory/add", copies(which, quantity) | {"paid_each": "77.31"})
    befriend(run, "Ann", "Ben")
    return run


def befriend(ask, a: str, b: str) -> None:
    ask(a, "/api/friends/request", {"username": b})
    ask(b, "/api/friends/accept", {"username": a})


def offer(ask, who="Ann", whom="Ben", give=None, get=None, expect=200, **more):
    body = {"username": whom, "give": give or [], "get": get or [], **more}
    return ask(who, "/api/trades", body, expect)


def answer(ask, who: str, trade: dict, what: str, expect=200, **body):
    if what != "end":
        body = {"revision": trade["revision"], **body}
    return ask(who, f"/api/trades/{trade['id']}/{what}", body, expect)


def mine(ask, who: str) -> list[tuple]:
    return [(t["username"], t["status"], t["your_turn"]) for t in ask(who, "/api/trades")["trades"]]


def test_an_offer_shows_both_players_their_own_side(ask):
    sent = offer(
        ask, give=[copies(RING, 2), copies(RARE)], get=[copies(FLIP, 3)],
        cash_usd="1.25", cash_from_you=False,
    )  # fmt: skip
    assert sent["username"] == "Ben"
    assert sent["status"] == "open"
    assert sent["your_turn"] is False
    assert sent["give_usd"] == 3.0
    assert sent["get_usd"] == 0.75
    assert [(i["name"], i["quantity"], i["price_usd"]) for i in sent["give"]] == [
        ("Sol Ring", 2, 1.5),
        ("Sol Ring", 1, None),  # no price is said, never counted as free
    ]
    (seen,) = ask("Ben", "/api/trades")["trades"]
    assert seen["username"] == "Ann"
    assert seen["your_turn"] is True
    assert seen["give"] == sent["get"]
    assert seen["get"] == sent["give"]
    assert seen["give_usd"] == 0.75
    assert seen["get_usd"] == 3.0
    assert sent["cash_usd"] == 1.25
    assert sent["cash_from_you"] is False
    assert seen["cash_usd"] == 1.25
    assert seen["cash_from_you"] is True
    assert ask("Ben", "/api/me")["trade_offers"] == 1
    assert ask("Ann", "/api/me")["trade_offers"] == 0
    # Written out rather than taken from the code: a new field must be shared on purpose.
    assert set(seen) == {
        "id", "username", "private", "status", "your_turn", "revision", "updated_on",
        "expires_on", "cash_usd", "cash_from_you", "you_confirmed", "they_confirmed",
        "give", "get", "give_usd", "get_usd", "give_today_usd", "get_today_usd",
    }  # fmt: skip
    assert set(seen["get"][0]) == {
        "scryfall_id", "oracle_id", "name", "code", "set_name", "finish", "condition", "language",
        "quantity", "price_usd", "price_today_usd", "available", "image", "image_normal",
    }  # fmt: skip


def test_prices_are_kept_as_they_were_beside_todays(ask, conn):
    offer(ask, give=[copies(RING, 2)], get=[copies(FLIP)])
    conn.execute("UPDATE printings SET usd = 5 WHERE set_code = 'c21'")
    (seen,) = ask("Ann", "/api/trades")["trades"]
    assert seen["give_usd"] == 3.0
    assert seen["give_today_usd"] == 10.0
    assert seen["get_usd"] == 0.25
    assert seen["get_today_usd"] == 0.25
    assert seen["give"][0]["price_usd"] == 1.5
    assert seen["give"][0]["price_today_usd"] == 5.0


def test_accepting_changes_no_collection(ask, conn):
    def owned():
        return conn.execute("SELECT * FROM inventory_items ORDER BY 1, 2").fetchall()

    before = owned()
    sent = offer(ask, give=[copies(RING)], get=[copies(FLIP)])
    assert "their turn" in answer(ask, "Ann", sent, "accept", 409)  # not one's own offer
    assert answer(ask, "Ben", sent, "accept")["status"] == "accepted"
    assert mine(ask, "Ann") == [("Ben", "accepted", False)]
    assert owned() == before
    for what, body in (("accept", {}), ("change", {"give": [copies(FLIP)], "get": []})):
        assert "closed" in answer(ask, "Ben", sent, what, 409, **body)
    assert answer(ask, "Ann", sent, "end")["status"] == "canceled"  # called off
    assert "closed" in answer(ask, "Ben", sent, "end", 409)


def test_an_offer_goes_back_and_forth_until_one_of_them_ends_it(ask):
    sent = offer(ask, give=[copies(RING)], get=[copies(FLIP, 3)])
    back = answer(ask, "Ben", sent, "change", give=[copies(FLIP)], get=[copies(RING, 2)])
    assert back["revision"] == 2
    assert back["your_turn"] is False
    (seen,) = ask("Ann", "/api/trades")["trades"]
    assert seen["your_turn"] and [i["quantity"] for i in seen["give"]] == [2]
    # Ann may not answer the offer she saw before; only the one in force.
    for what, body in (("accept", {}), ("change", {"give": [copies(RING)], "get": []})):
        assert "changed since" in answer(ask, "Ann", sent, what, 409, **body)
    again = answer(ask, "Ben", back, "change", give=[copies(FLIP, 2)], get=[copies(RING, 2)])
    assert not again["your_turn"]  # changing one's own again leaves it with the other
    assert answer(ask, "Ann", again, "end")["status"] == "declined"
    taken_back = offer(ask, give=[copies(RING)])
    assert answer(ask, "Ann", taken_back, "end")["status"] == "canceled"
    assert ask("Ben", "/api/me")["trade_offers"] == 0


def test_cash_stays_with_who_pays_it_through_a_change(ask):
    sent = offer(ask, give=[copies(RING)], cash_usd="2", cash_from_you=False)
    back = answer(
        ask, "Ben", sent, "change", give=[], get=[copies(RING)], cash_usd="1.5", cash_from_you=True
    )
    assert back["cash_usd"] == 1.5
    assert back["cash_from_you"] is True
    (seen,) = ask("Ann", "/api/trades")["trades"]
    assert seen["cash_usd"] == 1.5
    assert seen["cash_from_you"] is False


def test_only_cards_that_are_there_can_be_offered(ask, conn):
    assert "You do not have enough copies of Sol Ring" in offer(
        ask, give=[copies(RING, 3)], expect=409
    )
    assert "You do not have enough" in offer(ask, give=[copies(FLIP)], expect=409)  # Ben's
    for wrong in ({"finish": "foil"}, {"condition": "LP"}, {"language": "fr"}):
        offer(ask, give=[copies(RING, **wrong)], expect=409)
    assert "Ben does not have enough copies of Delver" in offer(
        ask, get=[copies(FLIP, 4)], expect=409
    )
    nothing = {"id": "99999999-9999-4999-8999-999999999999"}
    assert "that card" in offer(ask, give=[copies(nothing)], expect=409)
    assert count(conn, "trades") == 0


def test_cards_that_are_gone_stop_an_acceptance(ask):
    for who, which, wording in (("Ann", RING, "Ann no longer has"), ("Ben", FLIP, "You no longer")):
        sent = offer(ask, give=[copies(RING)], get=[copies(FLIP)])
        ask(who, "/api/inventory/delete", {"entries": [
            {k: v for k, v in copies(which).items() if k != "quantity"}]})  # fmt: skip
        seen = ask("Ben", "/api/trades")["trades"][0]
        gone = seen["get"] if who == "Ann" else seen["give"]
        assert not gone[0]["available"]
        assert wording in answer(ask, "Ben", sent, "accept", 409)
        ask(who, "/api/inventory/add", copies(which, 2))
        assert answer(ask, "Ben", sent, "accept")["status"] == "accepted"


def test_nobody_but_its_owner_picks_from_a_private_collection(ask):
    ask("Ben", "/api/friends/privacy", {"private": True})
    refused = "Ben keeps their collection private"
    # The same words whether Ben has the card or not, so asking tells nothing.
    assert refused in offer(ask, get=[copies(FLIP)], expect=403)
    assert refused in offer(ask, get=[copies(RING, 9)], expect=403)
    sent = offer(ask, give=[copies(RING)])  # one's own can still be offered to them
    assert sent["private"] is True
    back = answer(ask, "Ben", sent, "change", give=[copies(FLIP, 2)], get=[copies(RING)])
    assert [i["name"][:6] for i in ask("Ann", "/api/trades")["trades"][0]["get"]] == ["Delver"]
    for more in ([copies(FLIP, 3)], [copies(FLIP, 2), copies(RARE)], [copies(FLIP, finish="foil")]):
        assert refused in answer(ask, "Ann", back, "change", 403, give=[copies(RING)], get=more)
    less = answer(ask, "Ann", back, "change", give=[copies(RING)], get=[copies(FLIP)])
    assert [i["quantity"] for i in less["get"]] == [1]
    # What Ann left out is Ben's to add again, not hers.
    assert refused in answer(ask, "Ann", less, "change", 403, give=[], get=[copies(FLIP, 2)])


def test_only_the_two_players_see_an_offer(ask):
    sent = offer(ask, give=[copies(RING)])
    befriend(ask, "Cat", "Ann")  # a friend of one of them is still not a party to it
    assert ask("Cat", "/api/trades")["trades"] == []
    for what, body in (
        ("accept", {}),
        ("end", {}),
        ("change", {"give": [], "get": [copies(RING)]}),
    ):
        assert answer(ask, "Cat", sent, what, 404, **body) == GONE
    made_up = sent | {"id": "99999999-9999-4999-8999-999999999999"}
    assert answer(ask, "Ben", made_up, "accept", 404) == GONE
    assert mine(ask, "Ben") == [("Ann", "open", True)]


def test_only_friends_of_this_moment_trade(ask):
    refused = "You are not friends with this player."
    for who, whom in (("Ann", "Cat"), ("Ann", "Nobody_Here"), ("Ann", "Ann"), ("Nameless", "Ann")):
        assert offer(ask, who, whom, give=[copies(RING)], expect=404) == refused
    ask("Cat", "/api/friends/request", {"username": "Ann"})  # asked, not answered
    assert offer(ask, "Ann", "Cat", give=[copies(RING)], expect=404) == refused

    for ending in ("remove", "block"):
        still_open = offer(ask, give=[copies(RING)])
        accepted = answer(ask, "Ben", offer(ask, give=[copies(RING)]), "accept")
        ask("Ben", f"/api/friends/{ending}", {"username": "Ann"})
        for who in ("Ann", "Ben"):
            assert ask(who, "/api/trades")["trades"] == []
            assert ask(who, "/api/me")["trade_offers"] == 0
        assert answer(ask, "Ben", still_open, "accept", 404) == GONE
        assert answer(ask, "Ann", accepted, "end", 404) == GONE
        if ending == "block":
            ask("Ben", "/api/friends/unblock", {"username": "Ann"})
        befriend(ask, "Ann", "Ben")  # friends again: what was open does not come back to life
        assert {status for _, status, _ in mine(ask, "Ben")} == {"canceled"}


def test_an_offer_expires(ask, conn):
    sent = offer(ask, give=[copies(RING)])
    days = "SELECT round(extract(epoch FROM expires_at - now()) / 86400) FROM trades"
    assert value(conn, days) == 14
    conn.execute("UPDATE trades SET expires_at = now()")
    assert mine(ask, "Ben") == [("Ann", "expired", False)]
    assert ask("Ben", "/api/me")["trade_offers"] == 0
    for what, body in (
        ("accept", {}),
        ("end", {}),
        ("change", {"give": [], "get": [copies(RING)]}),
    ):
        assert "closed" in answer(ask, "Ben", sent, what, 409, **body)


def test_changing_an_offer_gives_it_new_time(ask, conn):
    sent = offer(ask, give=[copies(RING)])
    conn.execute("UPDATE trades SET expires_at = now() + interval '1 hour'")
    answer(ask, "Ben", sent, "change", give=[], get=[copies(RING, 2)])
    two_weeks_again = value(conn, "SELECT expires_at - now() > interval '13 days' FROM trades")
    assert two_weeks_again is True


def test_those_that_wait_for_you_come_first(ask):
    offer(ask, "Ben", "Ann", give=[copies(FLIP)])
    closed = offer(ask, give=[copies(RING)])
    answer(ask, "Ann", closed, "end")
    offer(ask, give=[copies(RING)])
    assert mine(ask, "Ann") == [
        ("Ben", "open", True), ("Ben", "open", False), ("Ben", "canceled", False),
    ]  # fmt: skip


def test_offers_are_limited_and_old_ones_thinned_out(ask, conn, monkeypatch):
    monkeypatch.setattr(trades, "MAX_OPEN", 2)
    monkeypatch.setattr(trades, "KEEP_ENDED", 3)
    first, _ = offer(ask, give=[copies(RING)]), offer(ask, give=[copies(RING)])
    assert "2 unanswered offers" in offer(ask, give=[copies(RING)], expect=409)
    offer(ask, "Ben", "Ann", give=[copies(FLIP)])  # his own count, not hers
    answer(ask, "Ann", first, "end")
    for _ in range(5):
        answer(ask, "Ann", offer(ask, give=[copies(RING)]), "end")
    kept = conn.execute("SELECT status, count(*) FROM trades GROUP BY 1 ORDER BY 1").fetchall()
    assert kept == [("canceled", 3), ("open", 2)]


@pytest.mark.parametrize(
    "body",
    [
        {"give": [], "get": []},
        {"give": [copies(RING, 0)], "get": []},
        {"give": [copies(RING), copies(RING)], "get": []},
        {"give": [copies(RING) | {"user_id": IDS["Ben"]}], "get": []},
        {"give": [copies(RING) | {"finish": "shiny"}], "get": []},
        {"give": [copies(RING)] * 51, "get": []},
        {"give": [copies(RING)], "get": [], "cash_usd": "-1"},
        {"give": [copies(RING)], "get": [], "cash_usd": "0.001"},
        {"give": [copies(RING)], "get": [], "price_usd": "0"},
        {"give": [copies(RING)]},
    ],
)
def test_offers_that_make_no_sense_are_refused(ask, conn, body):
    ask("Ann", "/api/trades", {"username": "Ben", **body}, 422)
    assert count(conn, "trades") == 0


def test_every_route_needs_sign_in(client):  # noqa: F811
    trade = f"/api/trades/{IDS['Ann']}"
    assert client.get("/api/trades").status_code == 401
    for path in (
        "/api/trades",
        f"{trade}/change",
        f"{trade}/accept",
        f"{trade}/confirm",
        f"{trade}/end",
    ):
        assert client.post(path, json={}).status_code == 401


def test_two_answers_at_once_leave_one(ask, conn):
    """Ben accepts while Ann changes the offer: he never ends up with one he did not see."""
    with ThreadPoolExecutor(2) as pool:
        for _ in range(10):
            sent = offer(ask, give=[copies(RING)], get=[copies(FLIP)])
            path = f"/api/trades/{sent['id']}"
            changed = {"revision": 1, "give": [copies(RING)], "get": [copies(FLIP, 3)]}

            def act(who, what, body, path=path):
                try:
                    ask(who, f"{path}/{what}", body)
                    return True
                except AssertionError:
                    return False

            accepting = pool.submit(act, "Ben", "accept", {"revision": 1})
            changing = pool.submit(act, "Ann", "change", changed)
            assert accepting.result() != changing.result()
            state = conn.execute(
                "SELECT status, revision FROM trades WHERE id = %s", (sent["id"],)
            ).fetchone()
            assert state in (("accepted", 1), ("open", 2))
            ask("Ann", f"{path}/end", {})


def test_a_deleted_account_takes_its_trades_along(ask, conn):
    offer(ask, give=[copies(RING)], get=[copies(FLIP)])
    conn.execute("SELECT app_private.delete_account(%s)", (IDS["Ann"],))
    assert ask("Ben", "/api/trades")["trades"] == []
    assert count(conn, "trade_items") == 0


# ---------------------------------------------------------------- swapping (version 1.5)


def agree(ask, who="Ann", whom="Ben", **sides) -> dict:
    return answer(ask, whom, offer(ask, who, whom, **sides), "accept")


def holds(conn, who: str) -> dict[str, Held]:
    """What a player has, by set code."""
    return {
        code: Held(copies, paid, float(usd))
        for code, copies, paid, usd in conn.execute(
            "SELECT p.set_code, i.quantity, i.paid_copies, i.paid_usd FROM inventory_items i"
            " JOIN printings p USING (scryfall_id) WHERE user_id = %s",
            (IDS[who],),
        ).fetchall()
    }


def test_cards_change_hands_once_both_say_so(ask, conn):
    trade = agree(ask, give=[copies(RING)], get=[copies(FLIP, 3)])
    before = holds(conn, "Ann"), holds(conn, "Ben")
    said = answer(ask, "Ann", trade, "confirm")
    assert said["status"] == "accepted"
    assert said["you_confirmed"] is True
    assert said["they_confirmed"] is False
    assert answer(ask, "Ann", trade, "confirm") == said  # a second press is not Ben's
    assert (holds(conn, "Ann"), holds(conn, "Ben")) == before
    # Ben is told that it waits for him; Ann is not told about her own.
    assert ask("Ann", "/api/me")["trade_offers"] == 0
    assert ask("Ben", "/api/me")["trade_offers"] == 1

    done = answer(ask, "Ben", trade, "confirm")
    assert done["status"] == "done"
    assert done["you_confirmed"] is True
    assert done["they_confirmed"] is True
    assert {k: v.copies for k, v in holds(conn, "Ann").items()} == {"c21": 1, "lea": 1, "isd": 3}
    assert {k: v.copies for k, v in holds(conn, "Ben").items()} == {"c21": 1}
    after = holds(conn, "Ann"), holds(conn, "Ben")
    for who in ("Ann", "Ben"):
        assert answer(ask, who, trade, "confirm")["status"] == "done"  # and nothing moves again
        assert "closed" in answer(ask, who, trade, "end", 409)
        assert ask(who, "/api/me")["trade_offers"] == 0
        assert [status for _, status, _ in mine(ask, who)] == ["done"]
    assert (holds(conn, "Ann"), holds(conn, "Ben")) == after


def test_only_an_agreed_trade_can_be_confirmed_and_only_by_its_players(ask, conn):
    sent = offer(ask, give=[copies(RING)])
    assert "not been accepted" in answer(ask, "Ann", sent, "confirm", 409)
    trade = answer(ask, "Ben", sent, "accept")
    befriend(ask, "Cat", "Ann")
    assert answer(ask, "Cat", trade, "confirm", 404) == GONE
    assert "changed since" in answer(ask, "Ben", trade, "confirm", 409, revision=9)
    answer(ask, "Ben", trade, "confirm")
    answer(ask, "Ann", trade, "end")  # called off before both had said so
    for who in ("Ann", "Ben"):
        assert "closed" in answer(ask, who, trade, "confirm", 409)
    assert holds(conn, "Ben") == {"isd": Held(copies=3, with_own_price=3, cost=231.93)}


@pytest.mark.parametrize(("cash", "from_ann"), [("0", True), ("2.01", True), ("2.01", False)])
def test_what_the_cards_cost_carries_over(ask, conn, cash, from_ann):
    """What each player paid in all changes by the cash alone."""
    total = "SELECT paid_usd FROM (SELECT user_id, sum(paid_usd + (quantity - paid_copies) * 0.40)"
    total += " AS paid_usd FROM inventory_items GROUP BY 1) AS t WHERE user_id = %s"
    ask("Ben", "/api/inventory/add", copies(FLIP, 2))  # from a pack: these leave first
    before = {who: conn.execute(total, (IDS[who],)).fetchone()[0] for who in ("Ann", "Ben")}
    trade = agree(
        ask, give=[copies(RING), copies(RARE)], get=[copies(FLIP, 3)],
        cash_usd=cash, cash_from_you=from_ann,
    )  # fmt: skip
    conn.execute("UPDATE printings SET usd = 500")  # today's prices have no part in it
    answer(ask, "Ann", trade, "confirm")
    answer(ask, "Ben", trade, "confirm")
    paid = Decimal(cash) if from_ann else -Decimal(cash)
    after = {who: conn.execute(total, (IDS[who],)).fetchone()[0] for who in ("Ann", "Ben")}
    assert after == {"Ann": before["Ann"] + paid, "Ben": before["Ben"] - paid}
    # Ben gave 2 from a pack and 1 at $77.31, which he divides by the prices of what he got.
    got = holds(conn, "Ben")
    cost = Decimal("78.11") - paid
    assert got["isd"] == Held(copies=2, with_own_price=2, cost=154.62)
    assert Decimal(str(got["c21"][2])) + Decimal(str(got["lea"][2])) == cost
    assert got["c21"][2] > got["lea"][2] > 0


def test_more_cash_than_the_cards_cost_leaves_nothing_paid(ask, conn):
    trade = agree(ask, give=[copies(RING)], get=[copies(FLIP)], cash_usd="99", cash_from_you=False)
    answer(ask, "Ann", trade, "confirm")
    answer(ask, "Ben", trade, "confirm")
    assert holds(conn, "Ann")["isd"] == Held(copies=1, with_own_price=1, cost=0.0)
    assert holds(conn, "Ben")["c21"] == Held(copies=1, with_own_price=1, cost=176.31)


def test_received_copies_join_the_ones_already_owned(ask, conn):
    ask("Ann", "/api/inventory/add", copies(FLIP) | {"paid_each": "1"})
    trade = agree(ask, get=[copies(FLIP, 2)])  # a gift
    answer(ask, "Ann", trade, "confirm")
    answer(ask, "Ben", trade, "confirm")
    assert holds(conn, "Ann")["isd"] == Held(copies=3, with_own_price=3, cost=1.0)
    assert holds(conn, "Ben") == {"isd": Held(copies=1, with_own_price=1, cost=77.31)}


def test_agreed_cards_are_set_aside(ask):
    befriend(ask, "Cat", "Ann")
    first = agree(ask, give=[copies(RING)])
    open_offer = offer(ask, "Ann", "Cat", give=[copies(RING)])  # her other one
    agree(ask, give=[copies(RING)])
    aside = "not set aside for another trade"
    assert aside in offer(ask, "Ann", "Cat", give=[copies(RING)], expect=409)
    assert aside in offer(ask, "Cat", "Ann", get=[copies(RING)], expect=409)
    seen = ask("Cat", "/api/trades")["trades"][0]
    assert not seen["get"][0]["available"]
    assert aside in answer(ask, "Cat", open_offer, "accept", 409)
    # An agreed trade is not held against itself.
    assert all(t["get"][0]["available"] for t in ask("Ben", "/api/trades")["trades"])
    answer(ask, "Ben", first, "end")  # called off: free again
    assert answer(ask, "Cat", open_offer, "accept")["status"] == "accepted"


def test_a_card_that_is_gone_stops_the_whole_swap(ask, conn):
    trade = agree(ask, give=[copies(RING, 2), copies(RARE)], get=[copies(FLIP)])
    ask("Ann", "/api/inventory/remove", copies(RING))  # sold to somebody else meanwhile
    answer(ask, "Ann", trade, "confirm")
    before = holds(conn, "Ann"), holds(conn, "Ben")
    refused = answer(ask, "Ben", trade, "confirm", 409)
    assert "Ann no longer has enough copies of Sol Ring" in refused
    assert (holds(conn, "Ann"), holds(conn, "Ben")) == before
    (seen,) = ask("Ben", "/api/trades")["trades"]
    assert seen["status"] == "accepted"
    assert seen["you_confirmed"] is False
    ask("Ann", "/api/inventory/add", copies(RING))
    assert answer(ask, "Ben", trade, "confirm")["status"] == "done"


def test_a_full_collection_stops_the_whole_swap(ask, conn, monkeypatch):
    trade = agree(ask, give=[copies(RING)], get=[copies(FLIP)])
    answer(ask, "Ann", trade, "confirm")
    before = holds(conn, "Ann"), holds(conn, "Ben")
    with monkeypatch.context() as patch:
        patch.setattr(swap, "MAX_ROWS_PER_USER", 1)
        assert "no room" in answer(ask, "Ben", trade, "confirm", 409)
    assert (holds(conn, "Ann"), holds(conn, "Ben")) == before
    ask("Ben", "/api/inventory/add", copies(RING))
    conn.execute("UPDATE inventory_items SET quantity = 100000 WHERE user_id = %s AND scryfall_id"
                 " = %s", (IDS["Ben"], RING["id"]))  # fmt: skip
    assert "100,000 copies" in answer(ask, "Ben", trade, "confirm", 409)
    assert holds(conn, "Ann") == before[0]


def test_no_copy_is_lost_doubled_or_promised_twice_at_once(ask, conn, monkeypatch):
    """Ann's one free copy is asked for by two friends at once; then both trades of hers finish at
    once, each player pressing at the same moment."""
    monkeypatch.setenv("FREE_RATE_LIMIT_PER_MINUTE", "10000")
    befriend(ask, "Cat", "Ann")
    ask("Cat", "/api/inventory/add", copies(FLIP, 4))
    count = "SELECT scryfall_id, sum(quantity) FROM inventory_items GROUP BY 1 ORDER BY 1"
    all_copies = conn.execute(count).fetchall()

    def tried(who, trade, what):
        try:
            answer(ask, who, trade, what)
            return True
        except AssertionError as refused:
            assert "409" in str(refused)
            return False

    with ThreadPoolExecutor(4) as pool:
        for _ in range(6):
            both = [offer(ask, "Ann", n, give=[copies(RARE)]) for n in ("Ben", "Cat")]
            won = list(pool.map(tried, ("Ben", "Cat"), both, ("accept",) * 2))
            assert sorted(won) == [False, True]
            for trade in both:
                ask("Ann", f"/api/trades/{trade['id']}/end", {})

            trades_now = [
                agree(ask, "Ann", n, give=[copies(RING)], get=[copies(FLIP)])
                for n in ("Ben", "Cat")
            ]
            jobs = [(w, t) for t, n in zip(trades_now, ("Ben", "Cat"), strict=True)
                    for w in ("Ann", n)]  # fmt: skip
            assert all(pool.map(lambda job: tried(*job, "confirm"), jobs))
            assert conn.execute(count).fetchall() == all_copies
            assert holds(conn, "Ann")["isd"].copies == 2 and "c21" not in holds(conn, "Ann")
            for n in ("Ben", "Cat"):  # and back again
                back = agree(ask, n, "Ann", give=[copies(RING)], get=[copies(FLIP)])
                answer(ask, n, back, "confirm")
                answer(ask, "Ann", back, "confirm")
    assert conn.execute(count).fetchall() == all_copies


def test_trades_that_took_place_are_kept_first(ask, conn, monkeypatch):
    monkeypatch.setattr(trades, "KEEP_ENDED", 2)
    done = agree(ask, give=[copies(RING)])
    answer(ask, "Ann", done, "confirm")
    answer(ask, "Ben", done, "confirm")
    agreed = agree(ask, give=[copies(RARE)])  # never thinned out: its cards are set aside
    for _ in range(4):
        answer(ask, "Ann", offer(ask, give=[copies(RING)]), "end")
    kept = conn.execute("SELECT status, count(*) FROM trades GROUP BY 1 ORDER BY 1").fetchall()
    assert kept == [("accepted", 1), ("canceled", 1), ("done", 1)]
    assert answer(ask, "Ben", agreed, "end")["status"] == "canceled"


def test_an_amount_is_divided_to_the_cent():
    for total, weights in (("10", [1, 1, 1]), ("0.01", [5, 1]), ("7.77", [0, 0]), ("0", [1, 2])):
        parts = swap.shares(Decimal(total), [Decimal(w) for w in weights])
        assert sum(parts) == Decimal(total) and min(parts) >= 0
    assert swap.shares(Decimal("9"), [Decimal(2), Decimal(1)]) == [6, 3]
