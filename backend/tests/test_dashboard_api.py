"""The dashboard routes (Phase 8b): recorded values, movers, and where the value is."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.ingest.value_history import record_history
from app.services.dashboard import PARTS, concentration
from tests.test_inventory_api import C21, CMM, add, client, collection, other, supa  # noqa: F401

TODAY = date(2026, 12, 23)


@pytest.fixture(autouse=True)
def _on_one_day(monkeypatch):
    """The API's day and the test's are the same, even in a run that passes midnight."""
    monkeypatch.setattr("app.services.dashboard._today", lambda: TODAY)


def ago(days: int):
    return TODAY - timedelta(days=days)


def get(client, path="dashboard", headers=None, **params):  # noqa: F811
    response = client.get(f"/api/inventory/{path}", params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def reprice(conn, p: dict, column: str, price) -> None:
    conn.execute(
        f"UPDATE printings SET {column} = %s WHERE scryfall_id = %s",  # fixed names only
        (price, p["id"]),
    )


@pytest.mark.parametrize("path", ["dashboard", "movers"])
def test_needs_sign_in(client, path):  # noqa: F811
    assert client.get(f"/api/inventory/{path}", headers={"Authorization": ""}).status_code == 401


def test_a_new_player_sees_nothing_yet(client):  # noqa: F811
    body = get(client)
    assert body["history"] == []
    assert body["totals"]["entries"] == 0
    assert set(body["breakdown"]) == set(PARTS) and not any(body["breakdown"].values())
    assert set(body["stats"].values()) == {None}
    for part in ("concentration", "top_cards", "best_buys", "worst_buys"):
        assert body[part] == []
    assert get(client, "movers") == {"days": 7, "first_day": None, "gainers": [], "losers": []}


def test_history_is_the_recorded_days_only(client, conn):  # noqa: F811
    add(client, set="C21", number="263", quantity=2, paid_each="1.00")
    for days in (5, 2):  # the days between were not recorded, and stay absent
        record_history(conn, ago(days))
    body = get(client)
    assert body["history"] == [
        {"day": ago(d).isoformat(), "value_usd": 3.0, "paid_usd": 2.0, "copies": 2} for d in (5, 2)
    ]
    assert body["totals"] == collection(client)["totals"]


def test_every_way_of_dividing_the_value_adds_up_to_it(client, conn):  # noqa: F811
    conn.execute("SELECT app_private.refresh_browse()")
    add(client, set="C21", number="263", quantity=2)
    add(client, set="C21", number="263", finish="foil")
    add(client, set="CMM", number="400", quantity=3)
    add(client, set="ISD", number="51", finish="foil")  # no price today
    body = get(client)
    for part in body["breakdown"].values():
        assert round(sum(r["value_usd"] for r in part), 2) == body["totals"]["value_usd"] == 9.67
        assert sum(r["copies"] for r in part) == 7
    assert [(r["code"], r["value_usd"]) for r in body["breakdown"]["set"]] == [
        ("C21", 7.0),
        ("CMM", 2.67),
        ("ISD", 0.0),
    ]
    assert [(r["name"], r["copies"]) for r in body["breakdown"]["price"]] == [
        ("$1 to $5", 3),
        ("$0.25 to $1", 3),
        ("No price", 1),
    ]
    assert {r["name"] for r in body["breakdown"]["finish"]} == {"foil", "nonfoil"}
    assert [r["name"] for r in body["breakdown"]["condition"]] == ["NM"]
    assert [r["name"] for r in body["breakdown"]["color"]] == ["Colorless", "Blue"]
    assert [r["name"] for r in body["breakdown"]["type"]] == ["Artifact", "Creature"]


def test_a_card_the_slim_view_does_not_have_yet_still_counts(client):  # noqa: F811
    add(client, set="C21", number="263")
    breakdown = get(client)["breakdown"]
    assert [(r["name"], r["value_usd"]) for r in breakdown["color"]] == [("Other", 1.5)]
    assert [(r["name"], r["value_usd"]) for r in breakdown["type"]] == [("Other", 1.5)]


def test_movers_compare_each_finish_with_its_own_past_price(client, conn):  # noqa: F811
    add(client, set="C21", number="263", quantity=2)
    add(client, set="C21", number="263", quantity=1, condition="LP")  # the same card and finish
    add(client, set="C21", number="263", finish="foil")
    add(client, set="CMM", number="400")
    record_history(conn, ago(10))
    reprice(conn, C21, "usd", "2.00")
    reprice(conn, C21, "usd_foil", "3.00")
    body = get(client, "movers", days=7)
    assert body["first_day"] == ago(10).isoformat()
    [up], [down] = body["gainers"], body["losers"]
    assert up["finish"] == "nonfoil"
    assert up["copies"] == 3
    assert up["before_usd"] == 1.5
    assert up["price_usd"] == 2
    assert up["change_usd"] == 1.5
    assert up["code"] == "C21 263"
    assert up["since"] == ago(10).isoformat()
    assert down["finish"] == "foil"
    assert down["change_usd"] == -1.0
    assert up["image"].startswith("https://cards.scryfall.io/small/")


def test_movers_use_the_last_price_from_before_the_period(client, conn):  # noqa: F811
    add(client, set="CMM", number="400")
    for days, price in ((60, "9.00"), (20, "0.50"), (13, "0.60"), (3, "0.70")):
        reprice(conn, CMM, "usd", price)
        record_history(conn, ago(days))
    reprice(conn, CMM, "usd", "1.00")
    [week] = get(client, "movers", days=7)["gainers"]
    assert week["before_usd"] == 0.6
    assert week["since"] == ago(13).isoformat()
    [month] = get(client, "movers", days=30)["losers"]
    assert month["before_usd"] == 9.0
    assert get(client, "movers", days=90)["gainers"] == []
    assert get(client, "movers", days=365)["gainers"] == []  # we were not recording then


def test_a_price_far_older_than_the_period_is_not_used(client, conn):  # noqa: F811
    add(client, set="CMM", number="400")
    record_history(conn, ago(60))
    reprice(conn, CMM, "usd", "5.00")
    assert get(client, "movers", days=7)["gainers"] == []


@pytest.mark.parametrize("days", ["1", "0", "-7", "week"])
def test_only_the_three_periods(client, days):  # noqa: F811
    assert client.get("/api/inventory/movers", params={"days": days}).status_code == 422


def test_players_never_see_each_others_history_or_cards(client, other, conn):  # noqa: F811
    add(client, headers=other, set="C21", number="263", quantity=4)
    record_history(conn, ago(8))
    reprice(conn, C21, "usd", "9.00")
    mine, movers = get(client), get(client, "movers")
    assert mine["history"] == [] and mine["breakdown"]["set"] == []
    assert mine["top_cards"] == [] and mine["totals"]["entries"] == 0
    assert movers["gainers"] == [] and movers["first_day"] is None
    assert len(get(client, headers=other)["history"]) == 1
    assert len(get(client, "movers", headers=other)["gainers"]) == 1


def test_averages_top_cards_and_buys(client):  # noqa: F811
    add(client, set="C21", number="263", quantity=2, paid_each="1.00")  # worth 3.00, up 1.00
    add(client, set="C21", number="263", finish="foil", paid_each="6.00")  # worth 4.00, down 2.00
    add(client, set="CMM", number="400", quantity=4)  # worth 3.56, from packs: up 1.96
    add(client, set="ISD", number="51", finish="foil", paid_each="9.00")  # no price: left out
    body = get(client)
    assert [(c["code"], c["finish"], c["value_usd"]) for c in body["top_cards"]] == [
        ("C21 263", "foil", 4.0),
        ("CMM 400", "nonfoil", 3.56),
        ("C21 263", "nonfoil", 3.0),
    ]
    assert body["top_cards"][1]["paid_each_usd"] == 0.4
    assert [(b["gain_usd"], b["paid_each_usd"]) for b in body["best_buys"]] == [
        (1.96, 0.4),
        (1.0, 1.0),
    ]
    assert [(b["gain_usd"], b["paid_each_usd"]) for b in body["worst_buys"]] == [(-2.0, 6.0)]
    stats = body["stats"]
    assert stats["average_usd"] == 1.51
    assert stats["median_usd"] == 0.89
    assert stats["top_share"] == 1.0
    assert round(stats["gain_percent"], 2) == 10  # 0.96 gained on 9.60, the unpriced card left out


def test_concentration_is_the_share_of_the_dearest_copies():
    one_dear = [(Decimal("0.10"), 9), (Decimal("9.10"), 1)]
    assert concentration(one_dear, steps=10) == [
        0.0, 0.91, 0.92, 0.93, 0.94, 0.95, 0.96, 0.97, 0.98, 0.99, 1.0,
    ]  # fmt: skip
    assert concentration([(Decimal("2.00"), 1)], steps=4) == [0.0, 0.25, 0.5, 0.75, 1.0]
    assert concentration([]) == concentration([(Decimal(0), 5)]) == []
