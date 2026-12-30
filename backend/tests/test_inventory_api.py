"""Collection routes end to end: two signed-in players, every rule, isolation, CSV import."""

from __future__ import annotations

import re

import pytest
from fastapi.testclient import TestClient

from app import auth, db
from app.core import collection_csv
from app.ingest.repository import refresh_browse, sync_printings, upsert_cards
from app.ingest.scryfall_mapping import map_card, map_printing
from app.main import app
from app.services import collection_import
from app.services import inventory as inv
from tests.fake_supabase import ISSUER, SUPABASE_URL, FakeSupabase
from tests.readable import Paid
from tests.scryfall_samples import DELVER, FIRE_ICE, SOL_RING, printing

OTHER_USER = "4b1d2c3e-0000-4000-8000-00000000beef"

C21 = printing(SOL_RING, "c21", "263", prices={"usd": "1.50", "usd_foil": "4.00"})
CMM = printing(SOL_RING, "cmm", "400", finishes=["nonfoil"], prices={"usd": "0.89"})
ISD = printing(DELVER, "isd", "51", finishes=["foil"], prices={"usd_foil": None})


@pytest.fixture
def supa() -> FakeSupabase:
    return FakeSupabase()


@pytest.fixture
def client(conn, db_url, supa, monkeypatch):
    upsert_cards(conn, [map_card(c) for c in (SOL_RING, DELVER, FIRE_ICE)], {})
    sync_printings(conn, [map_printing(p) for p in (C21, CMM, ISD)])
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("SUPABASE_URL", SUPABASE_URL)
    auth.reset_signing_keys()
    url = f"{ISSUER}/.well-known/jwks.json"
    auth._keys_by_url[url] = auth.SigningKeys(url, supa.fetch)
    db.close_pool()
    with TestClient(app) as c:
        c.headers["Authorization"] = f"Bearer {supa.token()}"
        yield c
    db.close_pool()
    auth.reset_signing_keys()


@pytest.fixture
def other(client, supa):
    """The same app, signed in as a second player."""
    return {"Authorization": f"Bearer {supa.token(sub=OTHER_USER, email='other@example.com')}"}


def add(client, headers=None, **body):
    return client.post("/api/inventory/add", json=body, headers=headers)


def remove(client, headers=None, **body):
    return client.post("/api/inventory/remove", json=body, headers=headers)


def collection(client, headers=None, **params):
    return client.get("/api/inventory", params=params, headers=headers).json()


# --- sign-in -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "method,path",
    [
        ("GET", "/api/inventory"),
        ("POST", "/api/inventory/add"),
        ("POST", "/api/inventory/remove"),
        ("GET", f"/api/inventory/cards/{SOL_RING['oracle_id']}"),
        ("DELETE", "/api/inventory?confirm=everything"),
        ("GET", "/api/inventory/export"),
        ("GET", "/api/inventory/names?q=sol"),
        ("POST", "/api/inventory/price"),
        ("POST", "/api/inventory/price/clear?confirm=all-prices"),
        ("POST", "/api/inventory/delete"),
    ],
)
def test_every_route_needs_sign_in(client, method, path):
    del client.headers["Authorization"]
    resp = client.request(method, path, json={"set": "c21", "number": "263"})
    assert resp.status_code == 401


def test_a_user_id_in_the_body_is_refused_not_ignored(client):
    resp = add(client, set="c21", number="263", user_id=OTHER_USER)
    assert resp.status_code == 422
    assert OTHER_USER not in resp.text


# --- adding and removing -------------------------------------------------------------------


def test_add_by_code_then_by_id_increments_one_entry(client):
    assert add(client, set="C21", number="263", quantity=2).json() == {
        "scryfall_id": C21["id"],
        "quantity": 2,
    }
    assert add(client, scryfall_id=C21["id"]).json()["quantity"] == 3
    assert collection(client)["totals"]["entries"] == 1


def test_finish_condition_and_language_make_separate_entries(client):
    add(client, set="c21", number="263")
    add(client, set="c21", number="263", finish="foil")
    add(client, set="c21", number="263", condition="LP")
    add(client, set="c21", number="263", language="ja")
    add(client, set="c21", number="263", language="tlh")  # Klingon exists on Scryfall
    totals = collection(client)["totals"]
    assert totals["entries"] == 5
    assert totals["copies"] == 5
    assert totals["cards"] == 1


def test_a_finish_the_printing_never_had_is_refused(client):
    resp = add(client, set="cmm", number="400", finish="foil")
    assert resp.status_code == 422
    assert "foil" in resp.json()["detail"]


@pytest.mark.parametrize(
    "body",
    [
        {"set": "c21"},  # half a code
        {"scryfall_id": C21["id"], "set": "c21", "number": "263"},  # both ways at once
        {},
        {"set": "c21", "number": "263", "quantity": 0},
        {"set": "c21", "number": "263", "quantity": 1001},
        {"set": "c21", "number": "263", "finish": "gold"},
        {"set": "c21", "number": "263", "condition": "mint"},
        {"set": "c21", "number": "263", "language": "xx"},
        {"scryfall_id": "not-a-uuid"},
    ],
)
def test_bad_bodies_are_422(client, body):
    assert add(client, **body).status_code == 422


def test_unknown_printing_is_404(client):
    assert add(client, set="c21", number="999").status_code == 404


def test_remove_some_then_all(client):
    add(client, set="c21", number="263", quantity=3)
    assert remove(client, set="c21", number="263").json()["quantity"] == 2
    assert remove(client, set="c21", number="263", quantity=2).json()["quantity"] == 0
    assert collection(client)["items"] == []


def test_removing_more_than_you_own_is_refused(client):
    add(client, set="c21", number="263", quantity=2)
    resp = remove(client, set="c21", number="263", quantity=3)
    assert resp.status_code == 409
    assert resp.json()["detail"] == "You own only 2 of that."
    assert collection(client)["totals"]["copies"] == 2  # nothing removed


def test_removing_something_you_do_not_own_is_404(client):
    add(client, set="c21", number="263")
    assert remove(client, set="c21", number="263", finish="foil").status_code == 404


def test_collection_size_limit(client, monkeypatch):
    monkeypatch.setattr(inv, "MAX_ROWS_PER_USER", 2)
    add(client, set="c21", number="263")
    add(client, set="cmm", number="400")
    assert add(client, set="isd", number="51", finish="foil").status_code == 409
    assert add(client, set="c21", number="263").status_code == 200  # existing entry still grows


def test_copies_per_entry_limit(client, monkeypatch):
    monkeypatch.setattr(inv, "MAX_QUANTITY", 5)
    add(client, set="c21", number="263", quantity=5)
    assert add(client, set="c21", number="263").status_code == 422


# --- reading -------------------------------------------------------------------------------


def test_listing_values_each_entry_at_its_finish_price(client):
    add(client, set="c21", number="263", quantity=2)  # 2 x $1.50
    add(client, set="c21", number="263", finish="foil")  # 1 x $4.00
    add(client, set="isd", number="51", finish="foil")  # no foil price
    body = collection(client)
    assert [(i["name"], i["finish"], i["value_usd"]) for i in body["items"]] == [
        ("Delver of Secrets // Insectile Aberration", "foil", None),
        ("Sol Ring", "foil", 4.0),
        ("Sol Ring", "nonfoil", 3.0),
    ]
    assert body["items"][1]["code"] == "C21 263"
    assert body["totals"] == {
        "entries": 3,
        "copies": 4,
        "cards": 2,
        "value_usd": 7.0,
        "unpriced_entries": 1,
        "paid_usd": 1.6,  # four cards from packs
        "paid_copies": 0,
        "gain_usd": 5.8,
        "gain_copies": 3,
    }


def test_search_and_paging(client):
    add(client, set="c21", number="263")
    add(client, set="cmm", number="400")
    add(client, set="isd", number="51", finish="foil")
    assert [i["code"] for i in collection(client, q="sol")["items"]] == ["C21 263", "CMM 400"]
    assert collection(client, q="%")["items"] == []  # LIKE wildcards are literal
    for q, codes in {
        "CMM": ["CMM 400"], "cmm 400": ["CMM 400"], "c21 #0263": ["C21 263"],
        "cmm 263": [], "cm": [],
    }.items():  # fmt: skip
        assert [i["code"] for i in collection(client, q=q)["items"]] == codes, q
    page = collection(client, limit=1, offset=1)
    assert [i["code"] for i in page["items"]] == ["C21 263"]
    assert page["totals"]["entries"] == 3  # totals cover everything, not the page


@pytest.mark.parametrize(
    "filters,expected",
    [
        ({"type": "artifact"}, ["C21 263 foil", "C21 263 nonfoil", "CMM 400 nonfoil"]),
        ({"type": "creature"}, ["ISD 51 foil"]),
        ({"text": "add {c}"}, ["C21 263 foil", "C21 263 nonfoil", "CMM 400 nonfoil"]),
        ({"text": "100%"}, []),  # a % is only a %
        ({"identity": "U"}, ["ISD 51 foil"]),
        ({"identity": "UC"}, ["C21 263 foil", "C21 263 nonfoil", "CMM 400 nonfoil", "ISD 51 foil"]),
        ({"identity": "UR", "identity_all": "true"}, []),
        ({"identity": ""}, ["C21 263 foil", "C21 263 nonfoil", "CMM 400 nonfoil"]),
        ({"format": "commander", "max_cmc": 1, "identity": "RC"},
         ["C21 263 foil", "C21 263 nonfoil", "CMM 400 nonfoil"]),
        ({"rarity": "mythic"}, ["CMM 400 nonfoil"]),  # the copy's own printing, not any printing
        ({"finish": "foil"}, ["C21 263 foil", "ISD 51 foil"]),
        ({"condition": "LP"}, ["CMM 400 nonfoil"]),
        ({"min_price": 1.51}, ["C21 263 foil"]),  # no price is not a match
        ({"min_cmc": 2}, []),
        ({"type": "wizard human"}, ["ISD 51 foil"]),
        ({"max_price": 1.5}, ["C21 263 nonfoil", "CMM 400 nonfoil"]),  # the foil costs 4
        ({"finish": "foil", "q": "c21"}, ["C21 263 foil"]),
        ({"finish": "etched"}, []),
    ],
)  # fmt: skip
def test_filters_describe_the_card_and_the_copy(client, conn, filters, expected):
    conn.execute("UPDATE printings SET rarity = 'mythic' WHERE set_code = 'cmm'")
    refresh_browse(conn)
    add(client, set="c21", number="263", quantity=2)
    add(client, set="c21", number="263", finish="foil")
    add(client, set="cmm", number="400", condition="LP")
    add(client, set="isd", number="51", finish="foil")
    body = collection(client, **filters)
    assert sorted(f"{i['code']} {i['finish']}" for i in body["items"]) == expected
    # what was found is counted over every page; the totals stay those of everything
    first = collection(client, **filters, limit=1)
    assert first["found"] == {
        "entries": len(expected),
        "copies": sum(i["quantity"] for i in body["items"]),
        "value_usd": pytest.approx(sum(i["value_usd"] or 0 for i in body["items"])),
    }
    assert body["totals"]["copies"] == 5


def test_without_filters_everything_is_found(client):
    add(client, set="c21", number="263", quantity=2)
    assert collection(client)["found"] == {"entries": 1, "copies": 2, "value_usd": 3.0}


def test_extras_are_cards_with_two_copies_over_all_printings(client, other):
    add(client, set="c21", number="263")
    add(client, set="isd", number="51", finish="foil")
    add(client, other, set="isd", number="51", finish="foil")  # someone else's is no second copy
    assert collection(client, extras=True)["items"] == []
    add(client, set="cmm", number="400")
    found = collection(client, extras=True)
    assert [i["code"] for i in found["items"]] == ["C21 263", "CMM 400"]
    assert found["found"]["copies"] == 2
    assert found["totals"]["copies"] == 3
    assert [i["code"] for i in collection(client, extras=True, q="cmm")["items"]] == ["CMM 400"]


def test_cards_of_one_set_by_its_code_or_name(client, other, conn):
    for row in (("c21", "Commander 2021"), ("cmm", "Commander Masters"), ("isd", "Innistrad")):
        insert = "INSERT INTO sets (code, name, set_type, digital) VALUES (%s, %s, 'core', false)"
        conn.execute(insert, row)
    conn.commit()
    add(client, set="c21", number="263", quantity=2)
    add(client, set="cmm", number="400")
    add(client, other, set="isd", number="51", finish="foil")

    def codes(headers=None, **params):
        return [i["code"] for i in collection(client, headers, **params)["items"]]

    assert codes(set="C21") == codes(set="commander 2021") == ["C21 263"]
    assert codes(set="commander") == ["C21 263", "CMM 400"]
    assert codes(set="isd") == codes(set="50%") == codes(set="commander", q="isd") == []
    assert collection(client, set="c21")["found"]["copies"] == 2
    # an extra is a card, whichever printing the second copy is
    assert codes(set="cmm", extras=True) == ["CMM 400"]

    def offered(q, of="sets", headers=None):
        params = {"q": q, "of": of}
        return client.get("/api/inventory/names", params=params, headers=headers)

    assert set(offered("comm").json()["names"]) == {"Commander 2021", "Commander Masters"}
    assert offered("cmm").json()["names"] == ["Commander Masters"]
    assert offered("innis").json()["names"] == []  # only someone else has a card of it
    assert offered("innis", headers=other).json()["names"] == ["Innistrad"]
    assert offered("sol").json()["names"] == []
    assert offered("comm", of="players").status_code == 422

    refresh_browse(conn)
    for typed in ("cmm 400", "CMM400"):
        assert codes(set=typed) == codes(q=typed) == ["CMM 400"]
        assert offered(typed, of="cards").json()["names"] == ["Sol Ring"]
    assert codes(set="cmm 263") == []
    assert offered("isd 51", of="cards").json()["names"] == []  # that copy is someone else's


def test_card_search_knows_what_i_own_and_tells_nobody_else(client, other, conn):
    refresh_browse(conn)
    add(client, set="c21", number="263")
    add(client, other, set="isd", number="51", finish="foil")

    def names(headers=None, **params):
        body = client.get("/api/cards", params=params, headers=headers).json()
        assert body["total"] == len(body["cards"])
        return {c["name"].split()[0] for c in body["cards"]}

    def codes(headers=None, **params):
        found = client.get("/api/cards/printings", params=params, headers=headers).json()
        return {p["set_code"] for p in found["printings"]}

    assert names(owned="true") == {"Sol"}
    assert names(owned="false") == {"Delver", "Fire"}
    assert names(other, owned="true") == {"Delver"}
    assert names(other, owned="false") == {"Sol", "Fire"}
    # in the list of printings it is about that very printing
    assert codes(owned="true") == {"C21"}
    assert codes(owned="false") == {"CMM", "ISD"}
    assert codes(other, owned="true") == {"ISD"}
    assert names(owned="true", type="creature") == set()
    remove(client, set="c21", number="263")  # at once, not after the hour other answers are kept
    assert names(owned="true") == set()


@pytest.mark.parametrize("path", ["/api/cards", "/api/cards/printings"])
def test_what_i_own_needs_sign_in_and_plain_search_does_not(client, path, monkeypatch):
    for bad in ("", "Bearer not.a.token"):
        headers = {"Authorization": bad}
        assert client.get(path, headers=headers).status_code == 200
        assert client.get(path, params={"owned": "true"}, headers=headers).status_code == 401
    monkeypatch.setenv("REQUIRE_HTTPS", "true")
    assert client.get(path, params={"owned": "true"}).status_code == 400
    assert client.get(path).status_code == 200


def test_filters_never_show_another_players_cards(client, other):
    add(client, other, set="c21", number="263")
    refused = collection(client, type="artifact", finish="nonfoil")
    assert refused["items"] == [] and refused["found"]["entries"] == 0


@pytest.mark.parametrize(
    "bad",
    [{"format": "zzz"}, {"identity": "XQ"}, {"rarity": "zzz"}, {"finish": "zzz"},
     {"condition": "zzz"}, {"max_price": -1}, {"text": "z" * 101}],
)  # fmt: skip
def test_unknown_filter_values_are_422_and_not_repeated(client, bad):
    resp = client.get("/api/inventory", params=bad)
    assert resp.status_code == 422 and "zzz" not in resp.text


def test_every_column_sorts_both_ways_with_empty_cells_last(client):
    add(client, set="c21", number="263", quantity=2, paid_each="1.00")  # A: $1.50, gain $1.00
    add(client, set="c21", number="263", finish="foil", condition="LP", paid_each="5.00")  # B: $4
    add(client, set="cmm", number="400", quantity=6, condition="DMG")  # C: $0.89, from packs
    add(client, set="isd", number="51", finish="foil", quantity=3, paid_each="2.00")  # D: no price
    letters = {("C21 263", "nonfoil"): "A", ("C21 263", "foil"): "B"}
    letters |= {("CMM 400", "nonfoil"): "C", ("ISD 51", "foil"): "D"}

    def order(sort, **page):
        items = collection(client, sort=sort, **page)["items"]
        return "".join(letters[i["code"], i["finish"]] for i in items)

    expected = {  # equal cells fall back to name, printing, finish: D, B, A, C
        "name": ("DBAC", "BACD"),
        "code": ("BACD", "DCBA"),
        "finish": ("ACDB", "DBAC"),
        "condition": ("DABC", "CBDA"),
        "copies": ("BADC", "CDAB"),
        "price": ("CABD", "BACD"),
        "value": ("ABCD", "CBAD"),
        "paid": ("CADB", "BDAC"),
        "gain": ("BACD", "CABD"),
    }
    assert {f"{c}_{way}" for c in expected for way in ("asc", "desc")} == set(inv.SORTS)
    for column, (up, down) in expected.items():
        assert order(f"{column}_asc") == up, column
        assert order(f"{column}_desc") == down, column
    for sort in inv.SORTS:  # pages neither repeat nor skip
        assert "".join(order(sort, limit=1, offset=n) for n in range(4)) == order(sort)
    assert collection(client)["items"] == collection(client, sort="name_asc")["items"]
    assert order("value_desc", q="sol") == "CBA"


def test_sorting_counts_collector_numbers_and_refuses_unknown_orders(client, conn):
    extra = [printing(SOL_RING, "c21", n) for n in ("9", "10")]
    sync_printings(conn, [map_printing(p) for p in (C21, CMM, ISD, *extra)])
    for number in ("263", "10", "9"):
        add(client, set="c21", number=number)
    codes = [i["code"] for i in collection(client, sort="code_asc")["items"]]
    assert codes == ["C21 9", "C21 10", "C21 263"]
    resp = client.get("/api/inventory", params={"sort": "<script>"})
    assert resp.status_code == 422 and "<script>" not in resp.text


def test_card_holdings_span_printings(client):
    add(client, set="c21", number="263", quantity=2)
    add(client, set="cmm", number="400")
    add(client, set="isd", number="51", finish="foil")
    body = client.get(f"/api/inventory/cards/{SOL_RING['oracle_id']}").json()
    assert body["copies"] == 3
    assert [i["code"] for i in body["items"]] == ["C21 263", "CMM 400"]
    none = client.get(f"/api/inventory/cards/{FIRE_ICE['oracle_id']}").json()
    assert none == {"copies": 0, "items": []}


# --- isolation between players -------------------------------------------------------------


def test_players_never_see_or_touch_each_others_copies(client, other):
    add(client, set="c21", number="263", quantity=4)
    for q in (None, "sol", "c21", "c21 263"):  # a search never widens past the player's own
        assert collection(client, headers=other, q=q)["items"] == [], q
    held = client.get(f"/api/inventory/cards/{SOL_RING['oracle_id']}", headers=other).json()
    assert held["copies"] == 0
    assert remove(client, headers=other, set="c21", number="263").status_code == 404
    add(client, headers=other, set="c21", number="263")
    assert collection(client)["totals"]["copies"] == 4  # mine untouched by their add
    assert collection(client, headers=other)["totals"]["copies"] == 1


def test_chosen_entries_are_deleted_together_and_only_mine(client, other):
    add(client, set="c21", number="263", quantity=4)
    add(client, set="c21", number="263", condition="LP")
    add(client, set="cmm", number="400")
    add(client, headers=other, set="c21", number="263")
    fields = ("scryfall_id", "finish", "condition", "language")
    keys = [{f: i[f] for f in fields} for i in collection(client)["items"]]
    chosen = [
        k for k in keys if k["condition"] == "LP" or k["scryfall_id"] != keys[0]["scryfall_id"]
    ]
    assert len(chosen) == 2

    def delete(entries, **extra):
        return client.post("/api/inventory/delete", json={"entries": entries} | extra)

    assert delete([]).status_code == 422
    assert delete(chosen * 501).status_code == 422
    assert delete(chosen, user_id=OTHER_USER).status_code == 422
    assert delete([{"scryfall_id": keys[0]["scryfall_id"]}]).status_code == 422  # which one?
    assert collection(client)["totals"]["entries"] == 3

    assert delete(chosen + chosen).json() == {"deleted_entries": 2}
    left = collection(client)["items"]
    assert [(i["code"], i["condition"], i["quantity"]) for i in left] == [("C21 263", "NM", 4)]
    assert delete(chosen).json() == {"deleted_entries": 0}  # again: harmless
    assert delete(keys).json() == {"deleted_entries": 1}
    assert collection(client, headers=other)["totals"]["copies"] == 1  # the same card, theirs


def test_accents_are_not_needed_to_find_my_cards(client, conn):
    conn.execute("UPDATE cards SET name = 'Söl Ring' WHERE name = 'Sol Ring'")
    refresh_browse(conn)
    add(client, set="c21", number="263")
    add(client, set="isd", number="51", finish="foil")
    assert [i["name"] for i in collection(client, q="sol ring")["items"]] == ["Söl Ring"]
    found = client.get("/api/inventory/names", params={"q": "sol"}).json()["names"]
    assert found == ["Söl Ring"]


def test_only_names_in_my_collection_are_offered(client, other, conn):
    refresh_browse(conn)
    add(client, set="c21", number="263")
    add(client, set="cmm", number="400")
    add(client, set="isd", number="51", finish="foil", headers=other)

    def offered(headers=None):
        params = {"q": "in"}  # Sol Ring, and Delver's "Insectile"
        return client.get("/api/inventory/names", params=params, headers=headers).json()["names"]

    assert offered() == ["Sol Ring"]  # once, though in two printings
    assert offered(other) == ["Delver of Secrets // Insectile Aberration"]


def test_deleting_everything_needs_confirmation_and_only_deletes_mine(client, other):
    add(client, set="c21", number="263")
    add(client, set="cmm", number="400")
    add(client, headers=other, set="c21", number="263")
    assert client.delete("/api/inventory").status_code == 422  # confirm is required
    assert client.delete("/api/inventory", params={"confirm": "yes"}).status_code == 400
    resp = client.delete("/api/inventory", params={"confirm": "everything"})
    assert resp.json() == {"deleted_entries": 2}
    assert collection(client)["items"] == []
    assert collection(client, headers=other)["totals"]["copies"] == 1


def test_rate_limited(client, monkeypatch):
    monkeypatch.setenv("FREE_RATE_LIMIT_PER_MINUTE", "2")
    codes = [client.get("/api/inventory").status_code for _ in range(3)]
    assert codes == [200, 200, 429]


# --- importing a CSV (4c-3); every file here is made up -----------------------------------

HEADER = "Name,Set code,Collector number,Foil,Quantity,Scryfall ID,Condition,Language"


def csv_file(*rows: str) -> str:
    return "\n".join([HEADER, *rows])


def upload(client, text: str | bytes, headers=None, **params):
    body = text.encode() if isinstance(text, str) else text
    return client.post(
        "/api/inventory/import",
        params=params,
        content=body,
        headers={"Content-Type": "text/csv", **(headers or {})},
    )


def owned(client, headers=None) -> dict[tuple[str, str], int]:
    items = collection(client, headers)["items"]
    return {(i["code"], i["finish"]): i["quantity"] for i in items}


FILE = csv_file(
    f"Sol Ring,C21,263,normal,2,{C21['id']},near_mint,en",
    "Sol Ring,CMM,400,normal,1,,near_mint,en",
    f"Sol Ring,C21,263,foil,1,{C21['id']},near_mint,en",
)


def test_import_needs_sign_in(client):
    del client.headers["Authorization"]
    assert upload(client, FILE).status_code == 401


def test_the_default_is_a_preview_that_writes_nothing(client):
    report = upload(client, FILE).json()
    assert report["mode"] == "replace"
    assert report["dry_run"] is True
    assert report["committed"] is False
    assert report["importing"] == {
        "rows": 3, "entries": 3, "copies": 4, "merged_rows": 0, "copies_with_price": 0,
    }  # fmt: skip
    assert report["changes"] == {"added": 3, "changed": 0, "unchanged": 0, "removed": 0}
    assert report["collection_after"] == {"entries": 3, "copies": 4}
    assert collection(client)["totals"]["entries"] == 0


def test_replace_makes_the_collection_match_the_file_and_is_idempotent(client):
    add(client, set="c21", number="263", quantity=5)  # will change to 2
    add(client, scryfall_id=ISD["id"], finish="foil")  # not in the file: removed
    preview = upload(client, FILE).json()
    assert preview["changes"] == {"added": 2, "changed": 1, "unchanged": 0, "removed": 1}

    done = upload(client, FILE, dry_run="false").json()
    assert done["committed"] is True
    assert owned(client) == {
        ("C21 263", "nonfoil"): 2,
        ("C21 263", "foil"): 1,
        ("CMM 400", "nonfoil"): 1,
    }
    again = upload(client, FILE, dry_run="false").json()
    assert again["changes"] == {"added": 0, "changed": 0, "unchanged": 3, "removed": 0}
    assert collection(client)["totals"]["copies"] == 4


def test_add_mode_adds_to_what_is_there(client):
    add(client, set="c21", number="263", quantity=5)
    report = upload(client, FILE, mode="add", dry_run="false").json()
    assert report["changes"] == {"added": 2, "changed": 1, "unchanged": 0, "removed": 0}
    assert owned(client)[("C21 263", "nonfoil")] == 7


def test_rows_for_the_same_entry_are_merged(client):
    text = csv_file(
        "Sol Ring,C21,263,normal,2,,near_mint,en",
        f"Sol Ring,C21,263,normal,3,{C21['id']},NM,English",
    )
    report = upload(client, text, dry_run="false").json()
    assert report["importing"] == {
        "rows": 2, "entries": 1, "copies": 5, "merged_rows": 1, "copies_with_price": 0,
    }  # fmt: skip
    assert owned(client) == {("C21 263", "nonfoil"): 5}


def test_each_row_uses_the_strongest_identifier_and_falls_back(client):
    unknown_id = "11111111-2222-4333-8444-555555555555"
    report = upload(
        client,
        csv_file(
            f"Sol Ring,C21,263,normal,1,{unknown_id},,",  # unknown ID: set and number win
            "Sol Ring,CMM,,normal,1,,,",  # name and set: one printing in CMM
            "Delver of Secrets,,,foil,1,,,",  # face name, one printing in all
            "Sol Ring,,,normal,1,,,",  # two printings: never guessed
            "Fire // Ice,,,normal,1,,,",  # a card we have, with no printing
            "Food,TMH3,31,normal,1,,,",  # a token
            "Delver of Secrets,ISD,51,normal,1,,,",  # ISD 51 is foil only
            "Sol Ring,C21,263,normal,1,,,true",  # bad language
        ),
    ).json()
    assert report["importing"]["rows"] == 3
    assert [(i["line"], i["code"]) for i in report["skipped"]["items"]] == [
        (5, "several_printings"),
        (6, "unknown_printing"),
        (7, "unknown_printing"),
        (8, "finish_not_made"),
        (9, "bad_language"),
    ]
    assert report["skipped"]["by_reason"] == {
        "bad_language": 1,
        "finish_not_made": 1,
        "several_printings": 1,
        "unknown_printing": 2,
    }
    assert FIRE_ICE["name"] == report["skipped"]["items"][1]["name"]


def test_replace_never_touches_another_players_collection(client, other):
    add(client, set="cmm", number="400", headers=other, quantity=4)
    upload(client, FILE, dry_run="false")
    upload(client, csv_file("Sol Ring,C21,263,normal,1,,,"), dry_run="false")
    assert owned(client) == {("C21 263", "nonfoil"): 1}
    assert owned(client, other) == {("CMM 400", "nonfoil"): 4}


def test_an_import_over_the_entry_limit_changes_nothing(client, monkeypatch):
    add(client, set="cmm", number="400")
    monkeypatch.setattr(collection_import, "MAX_ROWS_PER_USER", 2)
    resp = upload(client, FILE, dry_run="false")
    assert resp.status_code == 409
    assert owned(client) == {("CMM 400", "nonfoil"): 1}  # all or nothing


def test_add_mode_refuses_to_pass_the_copy_limit(client, monkeypatch):
    add(client, set="cmm", number="400", quantity=3)
    monkeypatch.setattr(collection_import, "MAX_QUANTITY", 3)
    resp = upload(client, csv_file("Sol Ring,CMM,400,normal,1,,,"), mode="add", dry_run="false")
    assert resp.status_code == 422
    assert owned(client) == {("CMM 400", "nonfoil"): 3}


SENTINEL = "zz-sentinel-9481"


@pytest.mark.parametrize(
    "body,status",
    [
        (f"{SENTINEL},Quantity\nx,1", 422),  # no column names a card
        ("", 422),
        (f"Name\n{SENTINEL}".encode("utf-16"), 422),  # not UTF-8
    ],
)
def test_unusable_files_are_refused_without_echoing_them(client, body, status):
    resp = upload(client, body)
    assert resp.status_code == status
    assert SENTINEL not in resp.text


def test_bad_parameters_are_422(client):
    assert upload(client, FILE, mode="merge").status_code == 422
    assert upload(client, FILE, dry_run="maybe").status_code == 422


def test_a_file_over_the_size_cap_is_413(client, monkeypatch):
    monkeypatch.setattr(collection_csv, "MAX_IMPORT_BYTES", 100)
    assert upload(client, FILE + "\n" + "Sol Ring,C21,263,,1,,,\n" * 10).status_code == 413


# --- exporting a CSV -----------------------------------------------------------------------


def test_an_export_imports_back_unchanged(client):
    add(client, set="c21", number="263", quantity=3, condition="LP", language="ja")
    add(client, set="c21", number="263", finish="foil", condition="DMG")
    add(client, scryfall_id=ISD["id"], finish="foil", condition="HP", language="zhs")
    before = collection(client)
    resp = client.get("/api/inventory/export")
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "text/csv; charset=utf-8"
    assert resp.headers["cache-control"] == "no-store"
    assert re.fullmatch(
        r'attachment; filename="mtg_collection_\d{4}_\d\d_\d\d\.csv"',
        resp.headers["content-disposition"],
    )
    again = upload(client, resp.content, dry_run="false").json()
    assert again["skipped"]["rows"] == 0
    assert again["changes"] == {"added": 0, "changed": 0, "unchanged": 3, "removed": 0}

    client.delete("/api/inventory", params={"confirm": "everything"})
    upload(client, resp.content, dry_run="false")  # and it restores an emptied collection
    assert collection(client) == before


def test_an_export_holds_only_the_players_own_cards(client, other):
    add(client, set="c21", number="263")
    add(client, set="cmm", number="400", headers=other)
    mine = client.get("/api/inventory/export").text
    theirs = client.get("/api/inventory/export", headers=other).text
    assert C21["id"] in mine and CMM["id"] not in mine
    assert CMM["id"] in theirs and C21["id"] not in theirs


def test_an_empty_collection_exports_just_the_header(client):
    lines = client.get("/api/inventory/export").text.splitlines()
    assert lines == [",".join(collection_csv.EXPORT_COLUMNS)]


# --- purchase prices -----------------------------------------------------------------------

RING = {"set": "c21", "number": "263"}  # $1.50 today
PRICED = HEADER + ",Purchase price,Purchase price currency"


def set_price(client, paid_each, headers=None, **body):
    body = {**(body or RING), "paid_each": paid_each}
    return client.post("/api/inventory/price", json=body, headers=headers)


def paid(client, headers=None) -> list[Paid]:
    """What each entry cost."""
    fields = ("quantity", "paid_copies", "paid_usd", "paid_each_usd", "gain_usd")
    return [
        Paid(*(i[f] if i[f] is None else round(i[f], 2) for f in fields))
        for i in collection(client, headers)["items"]
    ]


def test_different_prices_average_and_the_rest_come_from_packs(client):
    add(client, **RING, paid_each="0.79")
    add(client, **RING, paid_each="1.29")
    assert paid(client) == [Paid(copies=2, with_own_price=2, total=2.08, each=1.04, gain=0.92)]
    add(client, **RING, quantity=3)  # no price: 1/15 of a $6 pack each, 1.20 together
    assert paid(client) == [Paid(copies=5, with_own_price=2, total=3.28, each=0.66, gain=4.22)]
    held = client.get(f"/api/inventory/cards/{SOL_RING['oracle_id']}").json()["items"][0]
    assert held["paid_usd"] == 3.28
    assert held["paid_copies"] == 2


def test_a_loss_is_negative_and_free_is_a_price(client):
    add(client, **RING, paid_each="5")
    assert paid(client) == [Paid(copies=1, with_own_price=1, total=5.0, each=5.0, gain=-3.5)]
    set_price(client, 0)
    assert paid(client) == [Paid(copies=1, with_own_price=1, total=0.0, each=0.0, gain=1.5)]


def test_totals_compare_only_copies_with_a_price_today(client):
    add(client, **RING, quantity=2, paid_each="1.00")  # gain 1.00
    add(client, set="cmm", number="400")  # from a pack: gain 0.89 - 0.40
    add(client, set="isd", number="51", finish="foil", paid_each="3")  # no price today
    totals = collection(client)["totals"]
    assert totals["paid_usd"] == 5.4
    assert totals["paid_copies"] == 3
    assert totals["gain_usd"] == 1.49
    assert totals["gain_copies"] == 3
    assert Paid(copies=1, with_own_price=1, total=3.0, each=3.0, gain=None) in paid(client)


def test_removing_takes_unpriced_copies_first_then_the_average(client):
    add(client, **RING, quantity=3, paid_each="1.00")
    add(client, **RING, paid_each="3.00")
    add(client, **RING, quantity=2)
    remove(client, **RING, quantity=2)
    assert paid(client) == [Paid(copies=4, with_own_price=4, total=6.0, each=1.5, gain=0.0)]
    remove(client, **RING, quantity=1)
    assert paid(client) == [Paid(copies=3, with_own_price=3, total=4.5, each=1.5, gain=0.0)]
    assert remove(client, **RING, quantity=3).json()["quantity"] == 0


def test_a_price_can_be_corrected_and_forgotten(client, other):
    add(client, **RING, quantity=2)
    add(client, **RING, headers=other, paid_each="9")
    assert set_price(client, "2.25").json()["quantity"] == 2
    assert paid(client) == [Paid(copies=2, with_own_price=2, total=4.5, each=2.25, gain=-1.5)]
    # another player's is untouched
    assert paid(client, other) == [Paid(copies=1, with_own_price=1, total=9.0, each=9.0, gain=-7.5)]
    assert set_price(client, None).status_code == 200
    # back to a pack's price
    assert paid(client) == [Paid(copies=2, with_own_price=0, total=0.8, each=0.4, gain=2.2)]
    assert set_price(client, "1", set="cmm", number="400").status_code == 404


@pytest.mark.parametrize("bad", ["-1", "1.234", "1000000.01", "NaN", "Infinity", "cheap"])
def test_bad_prices_are_refused_without_echo(client, bad):
    for resp in (add(client, **RING, paid_each=bad), set_price(client, bad)):
        assert resp.status_code == 422
        assert "cheap" not in resp.text
    missing = client.post("/api/inventory/price", json=RING)
    assert missing.status_code == 422  # forgetting a price must be asked for
    assert collection(client)["items"] == []


def test_import_records_prices_and_reports_the_ones_it_cannot_use(client):
    text = "\n".join(
        [
            PRICED,
            "Sol Ring,C21,263,normal,1,,,,0.79,USD",
            "Sol Ring,C21,263,normal,1,,,,1.29,USD",
            "Sol Ring,C21,263,foil,1,,,,2.00,EUR",
            "Sol Ring,CMM,400,normal,1,,,,cheap,USD",
        ]
    )
    report = upload(client, text, prices="file", dry_run="false").json()
    assert report["skipped"]["rows"] == 0 and report["importing"]["copies"] == 4
    assert report["importing"]["copies_with_price"] == 2
    assert report["unused_prices"]["by_reason"] == {"bad_price": 1, "other_currency": 1}
    assert [i["line"] for i in report["unused_prices"]["items"]] == [4, 5]
    assert "cheap" not in str(report)
    assert Paid(copies=2, with_own_price=2, total=2.08, each=1.04, gain=0.92) in paid(client)
    again = upload(client, text, prices="file", dry_run="false").json()["changes"]
    assert again == {"added": 0, "changed": 0, "unchanged": 3, "removed": 0}
    upload(client, text, mode="add", prices="file", dry_run="false")
    assert Paid(copies=4, with_own_price=4, total=4.16, each=1.04, gain=1.84) in paid(client)


def test_replacing_from_a_file_without_prices_keeps_them(client):
    add(client, **RING, quantity=3, paid_each="2.00")
    same = csv_file("Sol Ring,C21,263,normal,3,,,")
    assert upload(client, same, dry_run="false").json()["changes"]["unchanged"] == 1
    upload(client, csv_file("Sol Ring,C21,263,normal,2,,,"), dry_run="false")
    assert paid(client) == [Paid(copies=2, with_own_price=2, total=4.0, each=2.0, gain=-1.0)]
    upload(client, csv_file("Sol Ring,C21,263,normal,5,,,"), dry_run="false")
    assert paid(client) == [Paid(copies=5, with_own_price=2, total=5.2, each=1.04, gain=2.3)]
    # a file that has the column decides, blanks included; a price alone counts as a change
    blank = PRICED + "\nSol Ring,C21,263,normal,5,,,,,"
    assert upload(client, blank, prices="file").json()["changes"]["changed"] == 1
    # that was the preview
    assert paid(client) == [Paid(copies=5, with_own_price=2, total=5.2, each=1.04, gain=2.3)]
    upload(client, blank, prices="file", dry_run="false")
    assert paid(client) == [Paid(copies=5, with_own_price=0, total=2.0, each=0.4, gain=5.5)]


def test_another_apps_prices_are_read_only_when_asked(client):
    """ManaBox fills in the market price of the day, which nobody paid."""
    text = PRICED + "\nSol Ring,C21,263,normal,3,,,,61.42,USD\nSol Ring,CMM,400,normal,1,,,,x,USD"
    report = upload(client, text, dry_run="false").json()
    assert report["prices"] == "pack"
    assert report["file_prices"] == 3
    assert report["importing"]["copies_with_price"] == 0
    assert report["unused_prices"]["rows"] == 0  # none was wanted
    assert Paid(copies=3, with_own_price=0, total=1.2, each=0.4, gain=3.3) in paid(client)
    report = upload(client, text, prices="file", dry_run="false").json()
    assert report["prices"] == "file"
    assert report["file_prices"] == 3
    assert Paid(copies=3, with_own_price=3, total=184.26, each=61.42, gain=-179.76) in paid(client)
    # A price given here survives a later import that does not read prices, and is counted.
    report = upload(client, text, prices="pack", dry_run="false").json()
    assert report["importing"]["copies_with_price"] == 3
    assert Paid(copies=3, with_own_price=3, total=184.26, each=61.42, gain=-179.76) in paid(client)
    assert upload(client, text, prices="guess").status_code == 422


def test_all_prices_are_forgotten_only_when_confirmed_and_only_mine(client, other):
    add(client, **RING, quantity=2, paid_each="9")
    add(client, set="cmm", number="400")
    add(client, **RING, headers=other, paid_each="9")
    url = "/api/inventory/price/clear"
    assert client.post(url).status_code == 422
    assert client.post(url, params={"confirm": "yes"}).status_code == 400
    assert collection(client)["totals"]["paid_usd"] == 18.4
    text = client.get("/api/inventory/export").text
    done = client.post(url, params={"confirm": "all-prices"})
    assert done.json() == {"changed_entries": 1}  # the other had no price to forget
    totals = collection(client)["totals"]
    assert totals["paid_usd"] == 1.2
    assert totals["paid_copies"] == 0
    assert totals["copies"] == 3
    assert paid(client, other) == [Paid(copies=1, with_own_price=1, total=9.0, each=9.0, gain=-7.5)]
    assert upload(client, text, dry_run="false").json()["prices"] == "file"  # an export undoes it
    assert collection(client)["totals"]["paid_usd"] == 18.4


def test_a_pack_price_is_never_written_down(client, conn):
    """It is worked out when read: an export leaves it out, so importing cannot make it a fact."""
    add(client, **RING, quantity=2)
    assert paid(client) == [Paid(copies=2, with_own_price=0, total=0.8, each=0.4, gain=2.2)]
    copies_with_own_price, paid_usd = conn.execute(
        "SELECT paid_copies, paid_usd FROM inventory_items"
    ).fetchone()
    assert copies_with_own_price == 0
    assert paid_usd == 0
    assert "0.4" not in client.get("/api/inventory/export").text


def test_an_export_keeps_prices_even_when_only_some_copies_have_one(client):
    add(client, **RING, quantity=3, paid_each="3.33")
    add(client, **RING, paid_each="0.01")  # 10.00 over 3 copies has no exact average
    add(client, **RING, quantity=2)
    before = collection(client)
    text = client.get("/api/inventory/export").text
    assert len(text.splitlines()) == 3  # one row for the priced copies, one for the rest
    again = upload(client, text, dry_run="false").json()
    assert again["changes"] == {"added": 0, "changed": 0, "unchanged": 1, "removed": 0}
    client.delete("/api/inventory", params={"confirm": "everything"})
    upload(client, text, dry_run="false")
    assert collection(client) == before
