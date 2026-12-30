"""GET /api/printings (lookup by set code and collector number) and a card's printings."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app import db
from app.api.cards import PRINTING_SORTS, listing_cache
from app.ingest.repository import refresh_browse, sync_printings, upsert_cards
from app.ingest.scryfall_mapping import map_card, map_printing
from app.main import app
from tests.scryfall_samples import DELVER, FIRE_ICE, REVERSIBLE, SOL_RING, printing

C21 = printing(SOL_RING, "c21", "263", released_at="2021-04-23", prices={"usd": "1.49"})
CMM = printing(
    SOL_RING, "cmm", "400", released_at="2023-08-04", prices={"usd": "0.89"}, rarity="rare"
)
SLD = printing(REVERSIBLE, "sld", "1500", released_at="2024-02-01", finishes=["foil"])
STAR = printing(DELVER, "isd", "51★", lang="ja", prices={"usd_foil": "2.10"}, rarity="common")


@pytest.fixture
def client(conn, db_url, monkeypatch):
    upsert_cards(conn, [map_card(c) for c in (SOL_RING, DELVER, FIRE_ICE)], {})
    sync_printings(conn, [map_printing(p) for p in (C21, CMM, SLD, STAR)])
    refresh_browse(conn)
    monkeypatch.setenv("DATABASE_URL", db_url)
    db.close_pool()
    with TestClient(app) as c:
        yield c
    db.close_pool()


def test_lookup_by_code_is_case_insensitive_on_the_set(client):
    body = client.get("/api/printings", params={"set": "C21", "number": "263"}).json()
    assert body["name"] == "Sol Ring"
    assert body["code"] == "C21 263"
    assert body["scryfall_id"] == C21["id"]
    assert body["oracle_id"] == SOL_RING["oracle_id"]
    assert body["prices"] == {"usd": 1.49, "usd_foil": None, "usd_etched": None}
    assert body["images"] == ["https://cards.scryfall.io/normal/front/sol.jpg"]
    assert client.get("/api/printings", params={"set": "c21", "number": "263"}).json() == body


def test_lookup_handles_unusual_collector_numbers(client):
    body = client.get("/api/printings", params={"set": "isd", "number": "51★"}).json()
    assert body["name"] == "Delver of Secrets // Insectile Aberration"
    assert body["lang"] == "ja"
    assert len(body["images"]) == 2  # one per face


def test_unknown_code_is_404(client):
    resp = client.get("/api/printings", params={"set": "c21", "number": "999"})
    assert resp.status_code == 404


@pytest.mark.parametrize(
    "params",
    [
        {"set": "c21"},  # no number
        {"number": "263"},  # no set
        {"set": "c", "number": "1"},  # too short
        {"set": "c21'; --", "number": "1"},  # not a set code
        {"set": "c21", "number": "x" * 17},
    ],
)
def test_bad_lookup_input_is_422(client, params):
    assert client.get("/api/printings", params=params).status_code == 422


def test_a_cards_printings_newest_first(client):
    body = client.get(f"/api/cards/{SOL_RING['oracle_id']}/printings").json()
    assert [p["code"] for p in body["printings"]] == ["SLD 1500", "CMM 400", "C21 263"]
    assert body["printings"][0]["finishes"] == ["foil"]


def test_a_card_without_printings_is_an_empty_list_and_unknown_is_404(client):
    fire = client.get(f"/api/cards/{FIRE_ICE['oracle_id']}/printings")
    assert fire.status_code == 200 and fire.json() == {"printings": []}
    missing = client.get("/api/cards/00000000-0000-4000-8000-000000000000/printings")
    assert missing.status_code == 404
    assert client.get("/api/cards/not-a-uuid/printings").status_code == 422


def test_printing_routes_share_the_free_rate_limit(client, monkeypatch):
    monkeypatch.setenv("FREE_RATE_LIMIT_PER_MINUTE", "3")
    codes = [
        client.get("/api/printings", params={"set": "c21", "number": "263"}).status_code,
        client.get(f"/api/cards/{SOL_RING['oracle_id']}/printings").status_code,
        client.get("/api/printings", params={"set": "c21", "number": "263"}).status_code,
        client.get(f"/api/cards/{SOL_RING['oracle_id']}/printings").status_code,
    ]
    assert codes == [200, 200, 200, 429]


# ---- /api/cards/printings: the card browser's list of every printing -----------------


def _codes(body):
    return [(p["set_code"], p["collector_number"]) for p in body["printings"]]


def test_printings_list_shows_each_reprint_as_its_own_row(client):
    body = client.get("/api/cards/printings", params={"q": "sol ring"}).json()
    assert body["total"] == 3
    assert _codes(body) == [("SLD", "1500"), ("CMM", "400"), ("C21", "263")]  # newest first
    c21 = body["printings"][2]
    assert c21["name"] == "Sol Ring" and c21["oracle_id"] == SOL_RING["oracle_id"]
    assert c21["scryfall_id"] == C21["id"]
    assert c21["set_name"] and c21["released_at"] == "2021-04-23"
    assert c21["price_usd"] == 1.49 and c21["prices"]["usd"] == 1.49
    # card fields the detail panel needs come along with each printing
    assert {"oracle_text", "legal_in", "type_line", "images", "thumbs"} <= c21.keys()


def test_printings_list_covers_every_card_with_printings(client):
    body = client.get("/api/cards/printings").json()
    assert body["total"] == 4  # Fire // Ice has no printing, so no row
    assert {p["name"] for p in body["printings"]} == {
        "Sol Ring",
        "Delver of Secrets // Insectile Aberration",
    }


def test_a_printings_price_is_its_cheapest_finish(client):
    star = client.get("/api/cards/printings", params={"q": "delver"}).json()["printings"][0]
    assert star["price_usd"] == 2.10  # only a foil price exists


def test_max_price_and_price_sort_use_each_printings_own_price(client):
    cheap = client.get("/api/cards/printings", params={"max_price": 1}).json()
    dear = client.get("/api/cards/printings", params={"min_price": 1.01}).json()
    assert all(p["price_usd"] > 1 for p in dear["printings"]) and dear["total"] > 0
    assert _codes(cheap) == [("CMM", "400")]  # unpriced SLD is not "under $1"
    by_price = client.get("/api/cards/printings", params={"sort": "price_asc"}).json()
    assert _codes(by_price) == [("CMM", "400"), ("C21", "263"), ("ISD", "51★"), ("SLD", "1500")]


def test_printings_pages_never_repeat_or_skip(client):
    seen = []
    for offset in range(4):
        page = client.get("/api/cards/printings", params={"limit": 1, "offset": offset}).json()
        seen += _codes(page)
    assert len(seen) == len(set(seen)) == 4


def test_printings_list_rejects_bad_input_without_echoing_it(client):
    resp = client.get("/api/cards/printings", params={"sort": "<script>"})
    assert resp.status_code == 422 and "<script>" not in resp.text
    assert client.get("/api/cards/printings", params={"format": "nope"}).status_code == 422
    assert client.get("/api/cards/printings", params={"limit": 500}).status_code == 422


def test_rarity_filters_printings_by_their_own_rarity(client):
    rare = client.get("/api/cards/printings", params={"rarity": "rare"}).json()
    assert _codes(rare) == [("CMM", "400")] and rare["printings"][0]["rarity"] == "rare"
    common = client.get("/api/cards/printings", params={"rarity": "common"}).json()
    assert _codes(common) == [("ISD", "51★")]


def test_rarity_filters_cards_by_any_of_their_printings(client):
    def names(rarity):
        body = client.get("/api/cards", params={"rarity": rarity}).json()
        return [c["name"] for c in body["cards"]]

    assert names("rare") == ["Sol Ring"]  # one row, though it has three printings
    assert names("uncommon") == ["Sol Ring"]
    assert names("common") == ["Delver of Secrets // Insectile Aberration"]
    assert names("mythic") == []  # Fire // Ice has no printing at all


def test_unknown_rarity_is_422_without_echoing_it(client):
    for route in ("/api/cards", "/api/cards/printings"):
        resp = client.get(route, params={"rarity": "<script>"})
        assert resp.status_code == 422 and "<script>" not in resp.text


@pytest.mark.parametrize(
    ("limit", "offset", "rows"),
    [(2, 0, 2), (10, 0, 4), (2, 2, 2), (3, 2, 2), (2, 10, 0)],  # full, short, last, past end
)
def test_total_is_right_whether_or_not_the_page_is_full(client, limit, offset, rows):
    body = client.get("/api/cards/printings", params={"limit": limit, "offset": offset}).json()
    assert body["total"] == 4
    assert len(body["printings"]) == rows


# (set code, number, set name, rarity), in no useful order
_SHELF = [
    ("bbb", "10", "Alpha Set", "mythic"),
    ("bbb", "9", "Alpha Set", "common"),
    ("bbb", "9a", "Alpha Set", "special"),
    ("aaa", "★", "Zeta Set", "rare"),
    ("aaa", "2", "Zeta Set", "uncommon"),
]


@pytest.mark.parametrize(
    ("sort", "expected"),
    [
        # numbers in counting order (9 before 10), one without digits last
        ("code_asc", ["AAA 2", "AAA ★", "BBB 9", "BBB 9a", "BBB 10"]),
        ("code_desc", ["BBB 10", "BBB 9a", "BBB 9", "AAA 2", "AAA ★"]),
        ("set_asc", ["BBB 9", "BBB 9a", "BBB 10", "AAA 2", "AAA ★"]),
        ("set_desc", ["AAA 2", "AAA ★", "BBB 9", "BBB 9a", "BBB 10"]),
        ("rarity_asc", ["BBB 9", "AAA 2", "AAA ★", "BBB 10", "BBB 9a"]),
        ("rarity_desc", ["BBB 9a", "BBB 10", "AAA ★", "AAA 2", "BBB 9"]),
    ],
)
def test_printings_sort_by_column(client, conn, sort, expected):
    shelf = [
        printing(SOL_RING, code, number, set_name=name, rarity=rarity)
        for code, number, name, rarity in _SHELF
    ]
    sync_printings(conn, [map_printing(p) for p in shelf])
    refresh_browse(conn)
    body = client.get("/api/cards/printings", params={"sort": sort}).json()
    assert [" ".join(code) for code in _codes(body)] == expected
    assert body["total"] == 5  # the set-name join neither drops nor repeats a row


@pytest.mark.parametrize("column", ["name", "type"])
def test_printings_sort_by_card_text_both_ways(client, column):
    field = {"name": "name", "type": "type_line"}[column]
    up, down = {"name": ("name", "name_desc"), "type": ("type_asc", "type_desc")}[column]
    values = [
        [
            p[field]
            for p in client.get("/api/cards/printings", params={"sort": s}).json()["printings"]
        ]
        for s in (up, down)
    ]
    assert len(set(values[0])) == 2
    assert values[0] == values[1][::-1] != values[1]


def test_column_sorts_page_without_gaps_and_respect_filters(client):
    for sort in PRINTING_SORTS:
        pages = [
            client.get("/api/cards/printings", params={"sort": sort, "limit": 1, "offset": o})
            for o in range(4)
        ]
        seen = [code for page in pages for code in _codes(page.json())]
        assert len(set(seen)) == 4, sort
        filtered = client.get("/api/cards/printings", params={"sort": sort, "q": "delver"})
        assert _codes(filtered.json()) == [("ISD", "51★")], sort


def test_newest_printings_come_first_then_the_most_played(client, conn):
    days = {"AAA": "2020-01-01", "DDD": "2026-02-01", "BBB": "2024-05-05", "CCC": "2025-03-03"}
    shelf = [printing(SOL_RING, code, "1", released_at=day) for code, day in days.items()]
    sync_printings(conn, [map_printing(p) for p in shelf])
    refresh_browse(conn)
    body = client.get("/api/cards/printings", params={"sort": "newest"}).json()
    assert [code for code, _ in _codes(body)] == ["DDD", "CCC", "BBB", "AAA"]


def test_cards_cannot_be_sorted_by_a_printings_column(client):
    assert client.get("/api/cards", params={"sort": "code_asc"}).status_code == 422


@pytest.mark.parametrize(
    ("q", "codes"),
    [
        ("cmm", ["CMM 400"]),
        ("CMM 400", ["CMM 400"]),
        (" c21  #0263 ", ["C21 263"]),
        ("isd 51★", ["ISD 51★"]),
        ("cmm 263", []),  # that number is in another set
        ("cm", []),  # part of a code is not a code
    ],
)
def test_a_set_code_finds_that_sets_printings_and_cards(client, q, codes):
    body = client.get("/api/cards/printings", params={"q": q}).json()
    assert [f"{p['set_code']} {p['collector_number']}" for p in body["printings"]] == codes
    assert body["total"] == len(codes)
    cards = client.get("/api/cards", params={"q": q}).json()
    assert {c["name"] for c in cards["cards"]} == {p["name"] for p in body["printings"]}
    assert cards["total"] == len(cards["cards"])


def test_a_set_code_that_is_also_in_names_finds_both_and_keeps_the_filters(client, conn):
    ice = map_printing(printing(SOL_RING, "ice", "1", prices={"usd": "9.00"}))
    sync_printings(conn, [map_printing(p) for p in (C21, CMM, SLD, STAR)] + [ice])
    refresh_browse(conn)
    names = lambda **p: {  # noqa: E731
        c["name"] for c in client.get("/api/cards", params={"q": "ice"} | p).json()["cards"]
    }
    assert names() == {"Fire // Ice", "Sol Ring"}
    assert names(type="artifact") == {"Sol Ring"}
    rows = client.get("/api/cards/printings", params={"q": "ice", "max_price": 1}).json()
    assert rows == {"total": 0, "printings": []}  # the set's one card costs more
    conn.execute("UPDATE cards SET edhrec_rank = CASE name WHEN 'Sol Ring' THEN 9 ELSE 1 END")
    conn.commit()
    refresh_browse(conn)
    listing_cache.clear()
    for path, key in (("/api/cards", "cards"), ("/api/cards/printings", "printings")):
        order = lambda sort: [  # noqa: E731
            c["name"]
            for c in client.get(path, params={"q": "ice", "sort": sort}).json()[key]  # noqa: B023
        ]
        assert order("popular")[0] == "Sol Ring"  # the set's own card first, though less played
        assert order("name")[0] == ("Fire // Ice" if key == "cards" else "Sol Ring")
