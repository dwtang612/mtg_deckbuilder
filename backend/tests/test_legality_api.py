"""Legality by format: a card's status everywhere, its recorded changes, recent changes."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app import db
from app.ingest.repository import refresh_browse, upsert_cards
from app.ingest.scryfall_mapping import map_card
from app.main import app
from tests.scryfall_samples import DELVER, SOL_RING


def _set(conn, card, fmt, status, days_ago):
    """Change one status (the trigger logs it), then date the logged row."""
    conn.execute(
        "UPDATE cards SET legalities = jsonb_set(legalities, ARRAY[%s], to_jsonb(%s::text))"
        " WHERE oracle_id = %s",
        (fmt, status, card["oracle_id"]),
    )
    conn.execute(
        "UPDATE legality_changes SET changed_at = now() - make_interval(days => %s)"
        " WHERE id = (SELECT max(id) FROM legality_changes)",
        (days_ago,),
    )


@pytest.fixture
def client(conn, db_url, monkeypatch):
    upsert_cards(conn, [map_card(c) for c in (SOL_RING, DELVER)], {})
    _set(conn, SOL_RING, "commander", "banned", days_ago=40)
    _set(conn, SOL_RING, "commander", "legal", days_ago=3)  # unbanned
    _set(conn, DELVER, "legacy", "restricted", days_ago=1)
    refresh_browse(conn)
    monkeypatch.setenv("DATABASE_URL", db_url)
    db.close_pool()
    with TestClient(app) as c:
        yield c
    db.close_pool()


def test_a_cards_status_everywhere_and_its_history_newest_first(client):
    body = client.get(f"/api/cards/{SOL_RING['oracle_id']}/legality").json()
    assert body["name"] == "Sol Ring"
    assert body["current"] == {"commander": "legal", "modern": "not_legal", "vintage": "restricted"}
    assert [(c["format"], c["old_status"], c["new_status"]) for c in body["changes"]] == [
        ("commander", "banned", "legal"),
        ("commander", "legal", "banned"),
    ]
    assert body["changes"][0]["changed_at"] > body["changes"][1]["changed_at"]


def test_one_change_and_unknown_cards(client):
    body = client.get(f"/api/cards/{DELVER['oracle_id']}/legality").json()
    assert len(body["changes"]) == 1  # Delver: one restriction
    missing = client.get("/api/cards/00000000-0000-4000-8000-000000000000/legality")
    assert missing.status_code == 404
    assert client.get("/api/cards/not-a-uuid/legality").status_code == 422


def test_recent_changes_window_and_format_filter(client):
    def changes(**params):
        body = client.get("/api/legality/changes", params=params).json()
        return [(c["name"], c["format"], c["new_status"]) for c in body["changes"]]

    assert changes() == [  # last 30 days, newest first; the 40-day-old ban is outside
        ("Delver of Secrets // Insectile Aberration", "legacy", "restricted"),
        ("Sol Ring", "commander", "legal"),
    ]
    assert len(changes(days=60)) == 3
    assert changes(format="commander") == [("Sol Ring", "commander", "legal")]
    assert changes(limit=1) == [
        ("Delver of Secrets // Insectile Aberration", "legacy", "restricted")
    ]


def test_bad_input_is_422_without_echoing_it(client):
    resp = client.get("/api/legality/changes", params={"format": "<script>"})
    assert resp.status_code == 422 and "<script>" not in resp.text
    assert client.get("/api/legality/changes", params={"days": 0}).status_code == 422
    assert client.get("/api/legality/changes", params={"limit": 501}).status_code == 422


def test_card_listings_carry_every_formats_status(client):
    sol = client.get("/api/cards", params={"q": "sol ring"}).json()["cards"][0]
    assert sol["legalities"] == {
        "commander": "legal",
        "modern": "not_legal",
        "vintage": "restricted",
    }
    # the format filter accepts every format Scryfall lists, not just the big ones
    assert client.get("/api/cards", params={"format": "paupercommander"}).status_code == 200
