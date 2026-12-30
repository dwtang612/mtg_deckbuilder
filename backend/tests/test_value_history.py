"""What the daily sync saves about collections and owned cards (Phase 8a)."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import UUID

import psycopg
import pytest
from psycopg.rows import dict_row

from app.ingest.repository import sync_printings, upsert_cards
from app.ingest.scryfall_mapping import map_card, map_printing
from app.ingest.value_history import record_history
from app.services.inventory import list_collection
from tests.readable import Script, value
from tests.scryfall_samples import DELVER, SOL_RING, printing
from tests.test_ingest_cli import cli  # noqa: F401 (a fixture)

ME = UUID("11111111-1111-4111-8111-111111111111")
YOU = UUID("22222222-2222-4222-8222-222222222222")
MONDAY = date(2026, 12, 21)

RING = printing(SOL_RING, "c21", "263", prices={"usd": "1.50", "usd_foil": "4.00"})
RING_2 = printing(SOL_RING, "cmm", "400", prices={"usd": "0.80"})
NO_PRICE = printing(DELVER, "isd", "51", prices={"usd": None})


def load(conn, *printings: dict) -> None:
    upsert_cards(conn, [map_card(SOL_RING), map_card(DELVER)], {})
    sync_printings(conn, [map_printing(p) for p in printings], 0)


def own(conn, user: UUID, p: dict, quantity=1, finish="nonfoil", paid_copies=0, paid="0"):
    conn.execute(
        "INSERT INTO inventory_items"
        " (user_id, scryfall_id, finish, quantity, paid_copies, paid_usd)"
        " VALUES (%s, %s, %s, %s, %s, %s)",
        (user, p["id"], finish, quantity, paid_copies, paid),
    )


def values(conn, user: UUID) -> dict[date, dict]:
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute("SELECT * FROM collection_values WHERE user_id = %s ORDER BY day", (user,))
        return {r["day"]: r for r in cur.fetchall()}


def price_days(conn, p: dict) -> list[date]:
    rows = conn.execute(
        "SELECT day FROM owned_prices WHERE scryfall_id = %s ORDER BY day", (p["id"],)
    )
    return [r[0] for r in rows.fetchall()]


@pytest.fixture
def owned(conn):
    load(conn, RING, RING_2, NO_PRICE)
    own(conn, ME, RING, 3, paid_copies=2, paid="1.00")
    own(conn, ME, RING, 1, "foil")
    own(conn, ME, RING_2, 5, paid_copies=5, paid="6.00")
    own(conn, ME, NO_PRICE, 2, paid_copies=1, paid="9.00")
    own(conn, YOU, RING_2, 1)
    return conn


def test_the_saved_day_is_what_the_collection_page_shows(owned, db_url):
    stats = record_history(owned, MONDAY)
    assert stats.collections == 2
    assert stats.prices == 2
    with psycopg.connect(db_url, row_factory=dict_row) as reader:
        for user in (ME, YOU):
            shown = list_collection(reader, user, q=None, limit=10, offset=0)["totals"]
            saved = values(owned, user)[MONDAY]
            for column in ("value_usd", "paid_usd", "copies", "cards", "unpriced_entries"):
                assert float(saved[column]) == shown[column], column
            assert float(saved["gain_usd"]) == shown["gain_usd"]
            assert saved["gain_copies"] == shown["gain_copies"]
    mine = values(owned, ME)[MONDAY]
    # 3 x 1.50 + 4.00 + 5 x 0.80; the unpriced card is counted as such, never as $0 of gain.
    # They cost 1.40 (one from a pack), 0.40 and 6.00
    assert mine["value_usd"] == Decimal("12.50")
    assert mine["gain_usd"] == Decimal("4.70")
    assert mine["copies"] == 11
    assert mine["cards"] == 2
    assert mine["unpriced_entries"] == 1
    assert values(owned, YOU)[MONDAY]["gain_usd"] == Decimal("0.40")


def test_a_second_run_on_one_day_adds_no_rows_and_keeps_the_latest_totals(owned):
    record_history(owned, MONDAY)
    own(owned, YOU, RING, 2)
    again = record_history(owned, MONDAY)
    assert again.prices == 0
    assert list(values(owned, YOU)) == [MONDAY]
    assert values(owned, YOU)[MONDAY]["value_usd"] == Decimal("3.80")


def test_each_day_is_kept_as_it_was(owned):
    record_history(owned, MONDAY)
    owned.execute("UPDATE printings SET usd = 2.50 WHERE scryfall_id = %s", (RING["id"],))
    record_history(owned, MONDAY + timedelta(days=1))
    assert [r["value_usd"] for r in values(owned, ME).values()] == [
        Decimal("12.50"),
        Decimal("15.50"),
    ]


def test_an_emptied_collection_is_recorded_as_zero_not_as_a_missing_day(owned):
    record_history(owned, MONDAY)
    owned.execute("DELETE FROM inventory_items WHERE user_id = %s", (ME,))
    record_history(owned, MONDAY + timedelta(days=1))
    empty = values(owned, ME)[MONDAY + timedelta(days=1)]
    assert empty["value_usd"] == 0
    assert empty["copies"] == 0
    assert empty["cards"] == 0
    assert empty["unpriced_entries"] == 0
    assert empty["gain_copies"] == 0
    assert empty["gain_usd"] is None


def test_prices_are_saved_once_a_week_for_owned_cards_with_a_price(owned):
    for day in range(7):  # Monday to Sunday
        record_history(owned, MONDAY + timedelta(days=day))
    assert price_days(owned, RING) == [MONDAY]
    assert price_days(owned, NO_PRICE) == []
    record_history(owned, MONDAY + timedelta(days=9))  # no run until Wednesday: still that week's
    assert price_days(owned, RING) == [MONDAY, MONDAY + timedelta(days=9)]
    row = owned.execute(
        "SELECT usd, usd_foil, usd_etched FROM owned_prices WHERE scryfall_id = %s", (RING["id"],)
    ).fetchone()
    assert row == (Decimal("1.50"), Decimal("4.00"), None)


def test_a_card_nobody_owns_is_not_priced_until_someone_does(conn):
    load(conn, RING, RING_2)
    own(conn, ME, RING)
    record_history(conn, MONDAY)
    assert price_days(conn, RING_2) == []
    own(conn, YOU, RING_2)
    record_history(conn, MONDAY + timedelta(days=2))  # bought midweek
    assert price_days(conn, RING_2) == [MONDAY + timedelta(days=2)]


def test_old_prices_thin_to_one_a_month_and_end_after_13_months(owned):
    today = MONDAY
    for week in range(70):
        today = MONDAY + timedelta(weeks=week)
        record_history(owned, today)
    days = price_days(owned, RING)
    recent = [d for d in days if d >= today - timedelta(days=63)]
    older = [d for d in days if d < today - timedelta(days=63)]
    assert len(recent) == 10  # every week
    months = [(d.year, d.month) for d in older]
    assert len(set(months)) == len(months) == 11  # one each
    # the first record of its month, except the oldest, whose month began before the cutoff
    assert all(d.day <= 7 for d in older[1:])
    assert today - timedelta(days=400) <= days[0] <= today - timedelta(days=365)
    assert len(values(owned, ME)) == 70  # totals are never thinned


def test_price_history_follows_a_printing_scryfall_reissues(owned):
    record_history(owned, MONDAY)
    reissued = {**RING, "id": "99999999-9999-4999-8999-999999999999"}
    load(owned, reissued, RING_2, NO_PRICE)
    assert price_days(owned, RING) == []
    assert price_days(owned, reissued) == [MONDAY]


def test_deleting_the_account_deletes_its_history_and_nobody_elses(owned):
    record_history(owned, MONDAY)
    owned.execute("SET ROLE mtg_app")
    try:
        owned.execute("SELECT * FROM app_private.delete_account(%s)", (ME,))
    finally:
        owned.execute("RESET ROLE")
    assert values(owned, ME) == {}
    record_history(owned, MONDAY + timedelta(days=1))
    assert values(owned, ME) == {}  # and the next sync does not bring it back
    assert len(values(owned, YOU)) == 2


def test_the_app_role_records_but_cannot_delete_a_players_history(owned):
    owned.execute("SET ROLE mtg_app")
    try:
        record_history(owned, MONDAY)
        record_history(owned, MONDAY + timedelta(weeks=60))  # updates, inserts and thins
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            owned.execute("DELETE FROM collection_values")
    finally:
        owned.execute("RESET ROLE")
    assert len(values(owned, ME)) == 2


@pytest.mark.parametrize("situation", ["new file", "unchanged file", "failed download"])
def test_every_run_of_the_sync_records_the_day(cli, conn, situation):  # noqa: F811
    assert cli.run() == Script.SUCCEEDED
    ring = conn.execute("SELECT scryfall_id FROM printings WHERE set_code = 'cmm'").fetchone()[0]
    own(conn, ME, {"id": ring}, 2)
    cli.scryfall.fail_oracle = situation == "failed download"
    code = cli.run(*([] if situation == "unchanged file" else ["--force"]))
    assert code == (1 if situation == "failed download" else 0)
    [(day, saved)] = values(conn, ME).items()
    assert abs((datetime.now(UTC).date() - day).days) <= 1  # a run across midnight
    assert saved["value_usd"] == Decimal("1.78")


def test_a_failure_to_record_fails_the_run(cli, conn, monkeypatch, ingest_script):  # noqa: F811
    def broken(*_):
        raise RuntimeError("no")

    monkeypatch.setattr(ingest_script, "record_history", broken)
    assert cli.run() == Script.FAILED  # so the daily job emails
    assert value(conn, "SELECT status FROM sync_runs") == "success"
