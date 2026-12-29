"""How long the largest possible trade takes: 50 different cards a side, between two collections at
the limit of 20,000 entries. `uv run pytest -s tests/test_trade_speed.py` prints the times.

The slowest step took 43 ms on 2026-12-29. The limit is about ten times that: a busy machine
passes, a step that has become many times slower does not. It says nothing of Google or Supabase.
"""

from __future__ import annotations

import time

import pytest

from app.ingest.repository import upsert_cards
from app.ingest.scryfall_mapping import map_card
from app.services.inventory import MAX_ROWS_PER_USER
from tests.scryfall_samples import SOL_RING
from tests.test_account_api import client, supa  # noqa: F401

SECONDS = 0.5
ROUNDS = 3  # the best of these counts, so one hiccup of the machine does not
A_SIDE = 50
IDS = {"Ann": "00000000-0000-4000-8000-000000000001", "Ben": "00000000-0000-4000-8000-000000000002"}
FIRST = {"Ann": 1, "Ben": MAX_ROWS_PER_USER + 1}  # of each player's printings


def entry(number: int) -> dict:
    return {
        "scryfall_id": f"00000000-0000-4000-b000-{number:012d}", "finish": "nonfoil",
        "condition": "NM", "language": "en", "quantity": 1,
    }  # fmt: skip


@pytest.fixture
def full_collections(conn):
    upsert_cards(conn, [map_card(SOL_RING)], {})
    conn.execute(
        "INSERT INTO printings (scryfall_id, oracle_id, set_code, set_name, collector_number, lang,"
        " released_at, rarity, finishes, usd, image_uris)"
        " SELECT ('00000000-0000-4000-b000-' || lpad(n::text, 12, '0'))::uuid, %s, 'big', 'Big',"
        " n::text, 'en', '2021-04-23', 'rare', '{nonfoil}', 1 + n %% 7, '{}'"
        " FROM generate_series(1, %s) AS n",
        (SOL_RING["oracle_id"], 2 * MAX_ROWS_PER_USER),
    )
    for name, uid in IDS.items():
        conn.execute("INSERT INTO players (user_id, username) VALUES (%s, %s)", (uid, name))
        conn.execute(
            "INSERT INTO inventory_items (user_id, scryfall_id, finish, quantity, paid_copies,"
            " paid_usd) SELECT %s, scryfall_id, 'nonfoil', 1, 1, 0.25 FROM printings"
            " WHERE collector_number::int BETWEEN %s AND %s",
            (uid, FIRST[name], FIRST[name] + MAX_ROWS_PER_USER - 1),
        )
    conn.execute(
        "INSERT INTO friendships (requester, addressee, accepted_at) VALUES (%s, %s, now())",
        tuple(IDS.values()),
    )
    conn.execute("ANALYZE printings, inventory_items")


def test_the_largest_trade_stays_quick(client, supa, conn, full_collections):  # noqa: F811
    headers = {n: {"Authorization": f"Bearer {supa.token(sub=uid)}"} for n, uid in IDS.items()}
    best: dict[str, float] = {}

    def timed(step: str, who: str, path: str, body: dict | None = None) -> dict:
        started = time.perf_counter()
        if body is None:
            resp = client.get(path, headers=headers[who])
        else:
            resp = client.post(path, json=body, headers=headers[who])
        took = time.perf_counter() - started
        assert resp.status_code == 200, resp.text
        best[step] = min(best.get(step, took), took)
        return resp.json()

    for turn in range(ROUNDS):
        give, get = (
            [entry(FIRST[n] + turn * A_SIDE + i) for i in range(A_SIDE)] for n in ("Ann", "Ben")
        )
        timed(
            "choose from a friend's cards", "Ann", "/api/friends/collection?username=Ben&limit=60"
        )
        offer = {"username": "Ben", "give": give, "get": get}
        trade = timed("send the offer", "Ann", "/api/trades", offer)
        path, seen = f"/api/trades/{trade['id']}", {"revision": trade["revision"]}
        timed("see the trades", "Ben", "/api/trades")
        timed("accept", "Ben", f"{path}/accept", seen)
        timed("first We traded", "Ann", f"{path}/confirm", seen)
        done = timed("second We traded, the swap", "Ben", f"{path}/confirm", seen)
        assert done["status"] == "done"

    print("\n" + "\n".join(f"{1000 * took:7.0f} ms  {step}" for step, took in best.items()))
    held = "SELECT count(*), count(*) FILTER (WHERE p.collector_number::int BETWEEN %s AND %s)"
    held += " FROM inventory_items i JOIN printings p USING (scryfall_id) WHERE i.user_id = %s"
    for name, uid in IDS.items():
        own = (FIRST[name], FIRST[name] + MAX_ROWS_PER_USER - 1, uid)
        assert conn.execute(held, own).fetchone() == (
            MAX_ROWS_PER_USER, MAX_ROWS_PER_USER - ROUNDS * A_SIDE,
        )  # fmt: skip
    slow = {step: round(took, 2) for step, took in best.items() if took > SECONDS}
    assert not slow, f"slower than {SECONDS} s: {slow}"
