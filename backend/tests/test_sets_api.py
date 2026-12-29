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


def set_rows(entries: list[dict]) -> list:
    return [map_set(e) for e in entries]


@pytest.fixture
def client(conn, db_url, monkeypatch):
    upsert(conn, [map_card(c) for c in (SOL_RING, DELVER, FIRE_ICE, FRAME)], {})
    rows = [
        printing(SOL_RING, "fra", "1", prices={"usd": "1.00"}),
        printing(SOL_RING, "fra", "300", prices={"usd_foil": "50.00"}),
        printing(DELVER, "fra", "2", prices={"usd": "9.00"}),
        printing(FIRE_ICE, "fra", "3", prices={}),
        printing(FRAME, "old", "4", prices={"usd": "2.00"}),
        printing(DELVER, "nau", "5", prices={}),
    ]
    sync_printings(conn, [map_printing(p) for p in rows])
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
    assert (fra["name"], fra["released_at"]) == ("Set fra", "2026-10-02")
    assert fra["icon"] == "https://svgs.scryfall.io/sets/fra.svg"
    assert fra["known"] == 3  # Sol Ring is in it twice
    # each card once, by its dearest printing here; without a price last
    assert [(c["name"], c["collector_number"]) for c in fra["cards"]] == [
        ("Sol Ring", "300"),
        ("Delver of Secrets // Insectile Aberration", "2"),
        ("Fire // Ice", "3"),
    ]
    assert fra["cards"][0]["images"] and fra["cards"][0]["legalities"]  # enough to open the card
    assert (found[4]["known"], found[4]["cards"]) == (0, [])  # announced, nothing shown yet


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
    assert (cards["total"], {c["name"] for c in cards["cards"]}) == (3, names)
    rows = client.get("/api/cards/printings", params={"set": code}).json()
    assert (rows["total"], {p["set_code"] for p in rows["printings"]}) == (4, {"FRA"})
    both = client.get("/api/cards/printings", params={"set": code, "q": "sol"}).json()
    assert both["total"] == 2
    searched = client.get("/api/cards", params={"q": "fra"}).json()["cards"]
    assert "Fragile Frame" in {c["name"] for c in searched}


def test_an_unknown_set_has_no_cards(client):
    assert client.get("/api/cards", params={"set": "zzz"}).json() == {"total": 0, "cards": []}
    assert client.get("/api/cards", params={"set": "x" * 11}).status_code == 422


def test_the_list_is_matched_without_rewriting_and_a_short_one_refused(conn):
    rows = set_rows(SETS)
    assert sync_sets(conn, rows) == len(rows)
    assert sync_sets(conn, rows) == 0
    assert sync_sets(conn, rows[1:]) == 1
    for short in ([], rows[:3]):
        with pytest.raises(PruneRefused):
            sync_sets(conn, short)
    assert conn.execute("SELECT count(*) FROM sets").fetchone()[0] == len(rows) - 1
    parent = conn.execute("SELECT parent_code FROM sets WHERE code = 'frc'").fetchone()
    assert parent == ("fra",)
