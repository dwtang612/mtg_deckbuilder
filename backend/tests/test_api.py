"""HTTP tests for the FastAPI app (health, front page, card browsing) against the test DB."""

from __future__ import annotations

import psycopg
import pytest
from fastapi.testclient import TestClient

from app import db, main
from app.ingest.repository import refresh_browse, upsert_cards
from app.ingest.scryfall_mapping import map_card
from app.main import app
from tests.scryfall_samples import DELVER, FIRE_ICE, SOL_RING

SOL = "Sol Ring"
DELVER_NAME = "Delver of Secrets // Insectile Aberration"
FIRE = "Fire // Ice"


@pytest.fixture
def client(conn, db_url, monkeypatch):
    """The real app, its pool pointed at the test DB, loaded with three sample cards.

    Sol Ring: colorless, cmc 1, $1.49, rank 1, commander + vintage (restricted).
    Delver: U, cmc 1, $2.10, rank 3000, commander + legacy, a creature.
    Fire // Ice: RU, cmc 4, no price, no rank, commander.
    """
    upsert_cards(conn, [map_card(c) for c in (SOL_RING, DELVER, FIRE_ICE)], {})
    refresh_browse(conn)
    monkeypatch.setenv("DATABASE_URL", db_url)
    db.close_pool()  # never reuse a pool opened against another database
    with TestClient(app) as c:  # runs the lifespan: opens and closes the pool
        yield c
    db.close_pool()


def names(resp) -> list[str]:
    assert resp.status_code == 200, resp.text
    return [c["name"] for c in resp.json()["cards"]]


def test_health_checks_the_database(client):
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "database": "up"}


def test_health_is_503_when_the_database_is_down(client, monkeypatch):
    class DownPool:
        def connection(self, timeout=None):
            raise psycopg.OperationalError("connection refused to secret-host:5432")

    monkeypatch.setattr(main, "get_pool", lambda: DownPool())
    resp = client.get("/health")
    assert resp.status_code == 503
    assert resp.json() == {"status": "unavailable", "database": "down"}
    assert "secret-host" not in resp.text  # never the connection details


def test_health_reuses_its_answer_for_a_few_seconds(client, monkeypatch):
    calls = []
    real_get_pool = main.get_pool

    def counting_get_pool():
        calls.append(1)
        return real_get_pool()

    monkeypatch.setattr(main, "get_pool", counting_get_pool)
    for _ in range(5):
        assert client.get("/health").status_code == 200
    assert len(calls) == 1  # one database query for five checks
    main.reset_health_cache()
    assert client.get("/health").status_code == 200
    assert len(calls) == 2


def test_security_headers_on_api_responses(client):
    resp = client.get("/api/cards")
    assert resp.headers["strict-transport-security"].startswith("max-age=")
    assert resp.headers["x-content-type-options"] == "nosniff"
    assert resp.headers["x-frame-options"] == "DENY"
    assert resp.headers["referrer-policy"] == "no-referrer"
    assert resp.headers["content-security-policy"] == main.API_CSP
    # error responses get them too
    assert client.get("/api/cards?sort=nope").headers["x-content-type-options"] == "nosniff"


def test_large_responses_are_compressed_and_keep_their_headers(client):
    big = client.get("/api/cards", params={"limit": 120}, headers={"accept-encoding": "gzip"})
    assert len(big.content) > 1000  # three sample cards with rules text
    assert big.headers["content-encoding"] == "gzip"
    assert big.headers["content-security-policy"] == main.API_CSP
    small = client.get("/api/cards/stats", headers={"accept-encoding": "gzip"})
    assert "content-encoding" not in small.headers  # under 1 KB: not worth compressing


def test_docs_pages_keep_working_without_a_policy(client):
    resp = client.get("/docs")
    assert resp.status_code == 200
    assert "content-security-policy" not in resp.headers  # Swagger UI loads from a CDN
    assert resp.headers["x-content-type-options"] == "nosniff"


def test_bad_query_values_are_not_echoed(client):
    for query in ("sort=%3Cscript%3Ealert(1)%3C/script%3E", "format=%3Cimg%20src%3Dx%3E"):
        resp = client.get(f"/api/cards?{query}")
        assert resp.status_code == 422
        assert "<" not in resp.text and "script" not in resp.text and "img" not in resp.text


def test_the_front_page_leads_to_the_website(client):
    resp = client.get("/", follow_redirects=False)
    assert resp.status_code == 307
    assert resp.headers["location"] == "https://mtgdeckwright.com"


def test_names_are_offered_the_likeliest_first(client):
    def offered(q):
        return client.get("/api/cards/names", params={"q": q}).json()["names"]

    assert offered("RI") == [SOL]  # a word starts with it
    assert offered(" ice") == [FIRE]
    assert offered("se") == [DELVER_NAME]
    # starting with it, then a word that does, then inside a word, whatever is played most
    assert offered("in") == [DELVER_NAME, SOL]
    assert offered("fi") == [FIRE]
    assert offered("%%") == offered("__") == offered("  ") == []
    for q in ("s", "x" * 101):
        assert client.get("/api/cards/names", params={"q": q}).status_code == 422
    assert client.get("/api/cards/names").status_code == 422


def test_accents_are_not_needed_to_find_a_name(client, conn):
    ring, hoard = "Lim-Dûl's Ring", "Lim-Dul Hoard"
    conn.execute("UPDATE cards SET name = %s WHERE name = %s", (ring, SOL))
    conn.execute("UPDATE cards SET name = %s WHERE name = %s", (hoard, FIRE))
    refresh_browse(conn)
    for q in ("dul", "LIM-DUL"):
        assert names(client.get("/api/cards", params={"q": q})) == [ring, hoard]
        assert client.get("/api/cards/names", params={"q": q}).json()["names"] == [ring, hoard]
    assert names(client.get("/api/cards", params={"q": "dûl"})) == [ring]
    assert names(client.get("/api/cards", params={"q": "dul’s"})) == [ring]  # a phone's apostrophe
    assert names(client.get("/api/cards", params={"q": "dul", "min_cmc": 2})) == [hoard]
    assert names(client.get("/api/cards", params={"q": "nazgul"})) == []


def test_list_defaults_to_popularity_with_unranked_last(client):
    resp = client.get("/api/cards")
    assert names(resp) == [SOL, DELVER_NAME, FIRE]
    assert resp.json()["total"] == 3


@pytest.mark.parametrize(
    ("params", "expected"),
    [
        ({"q": "sol"}, [SOL]),
        ({"q": "INSECTILE"}, [DELVER_NAME]),  # case-insensitive, matches the back face
        ({"text": "damage divided"}, [FIRE]),  # oracle text of a split card's face
        ({"format": "legacy"}, [DELVER_NAME]),
        ({"identity": "U"}, [DELVER_NAME]),  # colorless only when asked for
        ({"identity": "ur"}, [DELVER_NAME, FIRE]),
        ({"identity": "uc"}, [SOL, DELVER_NAME]),
        ({"identity": "ur", "identity_all": "true"}, [FIRE]),  # blue-red, not just blue
        ({"identity": "urc", "identity_all": "true"}, [SOL, FIRE]),
        ({"identity": "urg", "identity_all": "true"}, []),
        ({"identity": "u", "identity_all": "true"}, [DELVER_NAME]),
        ({"identity": "c", "identity_all": "true"}, [SOL]),
        ({"identity": "WUBRGC"}, [SOL, DELVER_NAME, FIRE]),
        ({"identity": "C"}, [SOL]),
        ({"identity": ""}, [SOL]),
        ({"type": "creature"}, [DELVER_NAME]),
        ({"max_cmc": 1}, [SOL, DELVER_NAME]),
        ({"min_cmc": 2}, [FIRE]),
        ({"min_cmc": 1, "max_cmc": 1}, [SOL, DELVER_NAME]),  # exactly 1
        ({"min_cmc": 5, "max_cmc": 1}, []),
        ({"min_price": 1.49}, [SOL, DELVER_NAME]),  # and unpriced cards by a minimum
        ({"min_price": 1.5, "max_price": 1000}, [DELVER_NAME]),
        ({"type": "wizard human"}, [DELVER_NAME]),  # every word, in any order
        ({"type": "wizard goblin"}, []),
        ({"text": "divided, damage"}, [FIRE]),
        ({"text": '"divided damage"'}, []),  # quotes keep words together
        ({"text": "“damage divided”"}, [FIRE]),  # as a phone types them
        ({"text": ' "" , '}, [SOL, DELVER_NAME, FIRE]),  # nothing to look for
        ({"max_price": 2}, [SOL]),  # unpriced cards are excluded by a price cap
        ({"q": "o", "max_cmc": 1, "identity": "UC"}, [SOL, DELVER_NAME]),  # filters combine
        ({"q": "no such card"}, []),
        ({"format": "vintage"}, [SOL]),  # restricted counts as playable
        # LIKE wildcards are literal characters, not "match anything"
        ({"q": "%"}, []),
        ({"q": "_"}, []),
        ({"text": "%"}, []),
        ({"type": "_"}, []),
        ({"q": "//"}, [DELVER_NAME, FIRE]),  # ordinary punctuation still matches
    ],
)
def test_filters(client, params, expected):
    assert names(client.get("/api/cards", params=params)) == expected


@pytest.mark.parametrize(
    ("sort", "expected"),
    [
        ("name", [DELVER_NAME, FIRE, SOL]),
        ("price_asc", [SOL, DELVER_NAME, FIRE]),  # unpriced last
        ("price_desc", [DELVER_NAME, SOL, FIRE]),  # unpriced still last
        ("cmc_desc", [FIRE, SOL, DELVER_NAME]),
    ],
)
def test_sorts(client, sort, expected):
    assert names(client.get("/api/cards", params={"sort": sort})) == expected


def test_pages_never_repeat_or_skip(client):
    seen = []
    for offset in range(3):
        resp = client.get("/api/cards", params={"limit": 1, "offset": offset})
        assert resp.json()["total"] == 3
        seen += names(resp)
    assert sorted(seen) == sorted([SOL, DELVER_NAME, FIRE])
    assert names(client.get("/api/cards", params={"offset": 3})) == []


@pytest.mark.parametrize(
    "params",
    [
        {"sort": "random"},
        {"format": "not_a_format"},
        {"identity": "XYZ"},
        {"limit": 0},
        {"limit": 121},
        {"max_cmc": -1},
        {"min_cmc": 21},
        {"min_price": -1},
        {"q": "x" * 101},
    ],
)
def test_bad_parameters_are_422(client, params):
    assert client.get("/api/cards", params=params).status_code == 422


def test_card_shape(client):
    cards = {c["name"]: c for c in client.get("/api/cards").json()["cards"]}
    sol, delver = cards[SOL], cards[DELVER_NAME]
    assert sol["legal_in"] == ["commander", "vintage"]  # restricted still counts as playable
    assert sol["price_usd"] == 1.49
    assert sol["cmc"] == 1.0
    assert len(delver["images"]) == 2 and len(delver["thumbs"]) == 2  # one per face
    assert cards[FIRE]["price_usd"] is None


def test_sql_injection_in_filters_is_inert(client):
    attack = "'; DROP TABLE cards; --"
    for key in ("q", "text", "type"):
        assert names(client.get("/api/cards", params={key: attack})) == []
    assert client.get("/api/cards").json()["total"] == 3


def test_stats(client):
    stats = client.get("/api/cards/stats").json()
    assert stats["cards"] == 3
    assert stats["last_sync"] is None
