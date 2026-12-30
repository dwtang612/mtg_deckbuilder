"""GET /api/sets/timeline, and listing the cards of one set."""

from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from app import db
from app.api import sets
from app.ingest.repository import PruneRefused, refresh_browse, sync_printings, sync_sets
from app.ingest.repository import upsert_cards as upsert
from app.ingest.scryfall_mapping import map_card, map_printing, map_set
from app.main import app
from tests.readable import count
from tests.scryfall_samples import DELVER, FIRE_ICE, SOL_RING, printing, sample

TODAY = date(2026, 12, 29)
# The name search "fra" finds this card; the set FRA does not hold it.
FRAME = sample(SOL_RING, name="Fragile Frame", oracle_id="00000000-0000-4000-8000-00000000f4a0")


def entry(code: str, day: str | None, kind: str = "expansion", **change) -> dict:
    return {
        "code": code,
        "name": f"Set {code}",
        "set_type": kind,
        "released_at": day,
        "icon_svg_uri": f"https://svgs.scryfall.io/sets/{code}.svg",
        **change,
    }


SETS = [
    entry("old", "2026-06-01"),
    entry("aaa", "2026-08-14"),
    entry("fra", "2026-10-02"),
    entry("now", "2026-12-29", "core"),
    entry("nau", "2027-02-05"),
    entry("mdd", "2027-04-09", "masters"),
    entry("frc", "2026-10-02", "commander", parent_set_code="FRA"),
    entry("fra2", "2026-10-02", parent_set_code="fra"),
    entry("pro", "2027-01-01", "promo"),
    entry("dig", "2027-01-02", digital=True),
    entry("tba", None),
]


ROWS = [
    printing(SOL_RING, "fra", "1", prices={"usd": "1.00"}),
    printing(SOL_RING, "fra", "300", prices={"usd_foil": "50.00"}),
    printing(DELVER, "fra", "2", prices={"usd": "9.00"}),
    printing(FIRE_ICE, "fra", "3", prices={}),
    printing(FRAME, "old", "4", prices={"usd": "2.00"}),
    printing(DELVER, "nau", "5", prices={}),
]


def set_rows(entries: list[dict]) -> list:
    return [map_set(e) for e in entries]


@pytest.fixture
def client(conn, db_url, monkeypatch):
    upsert(conn, [map_card(c) for c in (SOL_RING, DELVER, FIRE_ICE, FRAME)], {})
    sync_printings(conn, [map_printing(p) for p in ROWS])
    refresh_browse(conn)
    sync_sets(conn, set_rows(SETS))
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setattr(sets, "_today", lambda: TODAY)
    db.close_pool()
    with TestClient(app) as c:
        yield c
    db.close_pool()


def test_the_last_three_releases_then_what_is_to_come(client):
    found = client.get("/api/sets/timeline").json()["sets"]
    # no decks, promos, digital sets, sets without a day, or parts of another set
    assert [s["code"] for s in found] == ["AAA", "FRA", "NOW", "NAU", "MDD"]
    fra = found[1]
    assert fra["name"] == "Set fra"
    assert fra["released_at"] == "2026-10-02"
    assert fra["icon"] == "https://svgs.scryfall.io/sets/fra.svg"
    assert fra["known"] == 3  # Sol Ring is in it twice
    # each card once, by its dearest printing here; without a price last
    assert [(c["name"], c["collector_number"]) for c in fra["cards"]] == [
        ("Sol Ring", "300"),
        ("Delver of Secrets // Insectile Aberration", "2"),
        ("Fire // Ice", "3"),
    ]
    assert fra["cards"][0]["images"] and fra["cards"][0]["legalities"]  # enough to open the card
    assert found[4]["known"] == 0  # announced, nothing shown yet
    assert found[4]["cards"] == []


def test_the_next_day_is_worked_out_anew(client, monkeypatch):
    client.get("/api/sets/timeline")
    monkeypatch.setattr(sets, "_today", lambda: date(2027, 2, 5))
    found = client.get("/api/sets/timeline").json()["sets"]
    assert [s["code"] for s in found] == ["FRA", "NOW", "NAU", "MDD"]


def test_no_sets_yet_is_an_empty_list(client, conn):
    conn.execute("DELETE FROM sets")
    assert client.get("/api/sets/timeline").json() == {"sets": []}


@pytest.mark.parametrize("code", ["fra", "FRA", " fra "])
def test_a_set_is_listed_without_cards_that_only_sound_like_it(client, code):
    names = {"Sol Ring", "Delver of Secrets // Insectile Aberration", "Fire // Ice"}
    cards = client.get("/api/cards", params={"set": code}).json()
    assert cards["total"] == 3
    assert {c["name"] for c in cards["cards"]} == names
    rows = client.get("/api/cards/printings", params={"set": code}).json()
    assert rows["total"] == 4
    assert {p["set_code"] for p in rows["printings"]} == {"FRA"}
    both = client.get("/api/cards/printings", params={"set": code, "q": "sol"}).json()
    assert both["total"] == 2
    searched = client.get("/api/cards", params={"q": "fra"}).json()["cards"]
    assert "Fragile Frame" in {c["name"] for c in searched}


def test_an_unknown_set_has_no_cards(client):
    assert client.get("/api/cards", params={"set": "zzz"}).json() == {"total": 0, "cards": []}
    assert client.get("/api/cards", params={"set": "x" * 101}).status_code == 422
    assert client.get("/api/cards", params={"set": "%"}).json()["total"] == 0  # only a % sign


@pytest.mark.parametrize(
    "typed,codes",
    [
        ("far shores", {"FRA"}),  # exactly this name, though "Far Shores Decks" holds it too
        ("Shores", {"FRA", "FRC"}),
        ("shores FAR", {"FRA", "FRC"}),
        ("urza’s", {"OLD"}),  # a phone's apostrophe
        ("nau", {"NAU"}),  # a code first, though another set's name holds it
    ],
)
def test_a_set_is_found_by_its_name(client, conn, typed, codes):
    for code, name in {
        "fra": "Far Shores", "frc": "Far Shores Decks", "old": "Urza's Nautilus",
    }.items():  # fmt: skip
        conn.execute("UPDATE sets SET name = %s WHERE code = %s", (name, code))
    decks = printing(SOL_RING, "frc", "1", prices={"usd": "1.00"})
    sync_printings(conn, [map_printing(p) for p in [*ROWS, decks]])
    refresh_browse(conn)
    rows = client.get("/api/cards/printings", params={"set": typed}).json()["printings"]
    assert {r["set_code"] for r in rows} == codes


def test_set_names_are_offered_the_likeliest_first(client, conn):
    for code, name in {
        "fra": "Far Shores", "nau": "Shores of Nautilus", "old": "The Shoreline",
        "now": "Shores Without Cards",
    }.items():  # fmt: skip
        conn.execute("UPDATE sets SET name = %s WHERE code = %s", (name, code))

    def offered(q):
        return client.get("/api/sets/names", params={"q": q}).json()["names"]

    assert offered("shore") == ["Shores of Nautilus", "Far Shores", "The Shoreline"]
    assert offered("old") == ["The Shoreline"]  # by its code
    assert offered("%%") == offered("  ") == []
    assert client.get("/api/sets/names", params={"q": "s"}).status_code == 422


def test_one_card_by_its_code_and_number(client, conn):
    def names(path="/api/cards", **params):
        body = client.get(path, params=params).json()
        return [c["name"] for c in body.get("printings", body.get("cards"))]

    def offered(q):
        return client.get("/api/cards/names", params={"q": q}).json()["names"]

    for typed in ("fra 2", "FRA #002", "fra002"):
        assert names(q=typed) == names(set=typed) == offered(typed) == [DELVER["name"]], typed
    printings = "/api/cards/printings"
    assert names(printings, q="fra 300") == names(printings, set="fra300") == [SOL_RING["name"]]
    # FRA2 is a set of its own (without cards), so as a set filter it means that set
    assert names(set="fra2") == []
    assert offered("fra 77") == offered("zzz 1") == []


def test_the_list_is_matched_without_rewriting_and_a_short_one_refused(conn):
    rows = set_rows(SETS)
    assert sync_sets(conn, rows) == len(rows)
    assert sync_sets(conn, rows) == 0
    assert sync_sets(conn, rows[1:]) == 1
    for short in ([], rows[:3]):
        with pytest.raises(PruneRefused):
            sync_sets(conn, short)
    assert count(conn, "sets") == len(rows) - 1
    parent = conn.execute("SELECT parent_code FROM sets WHERE code = 'frc'").fetchone()
    assert parent == ("fra",)
