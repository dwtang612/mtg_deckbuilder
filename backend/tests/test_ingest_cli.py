"""The ingest script end to end: `run()` with Scryfall faked over HTTP and the test DB.

Covers what test_ingest_db.py does not: the manifest, downloads, the skip-if-unchanged check,
sync_runs bookkeeping on success and failure, and temp file cleanup.
"""

from __future__ import annotations

import gzip
import json
import tempfile
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from tests.readable import Run, Script, count, value
from tests.scryfall_samples import DELVER, FIRE_ICE, SOL_RING, TOKEN, printing, sample

MANIFEST_URL = "https://api.scryfall.com/bulk-data"
ORACLE_URL = "https://data.scryfall.io/oracle-cards/oracle.jsonl.gz"
SETS_URL = "https://api.scryfall.com/sets"
DEFAULT_URL = "https://data.scryfall.io/default-cards/default.json"
UPDATED_AT = "2026-12-15T09:00:00+00:00"


class FakeScryfall:
    """Serves the manifest and both bulk files; records every URL requested."""

    def __init__(self, updated_at: str = UPDATED_AT, fail_oracle: bool = False) -> None:
        self.updated_at = updated_at
        self.fail_oracle = fail_oracle
        self.requested: list[str] = []
        self.headers: list[httpx.Headers] = []
        oracle_lines = "\n".join(json.dumps(c) for c in (SOL_RING, DELVER, FIRE_ICE, TOKEN))
        self.oracle_body = gzip.compress(oracle_lines.encode())
        printings = [
            printing(SOL_RING, "c21", "263", prices={"usd": "1.49"}),
            printing(SOL_RING, "cmm", "400", prices={"usd": "0.89"}),
        ]
        self.default_body = json.dumps(printings).encode()
        self.sets: list[dict] | None = [
            {"code": "c21", "name": "Commander 2021", "set_type": "commander", "digital": False},
            {"code": "cmm", "name": "Commander Masters", "set_type": "masters", "digital": False},
        ]

    def handler(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        self.requested.append(url)
        self.headers.append(request.headers)
        if url == MANIFEST_URL:
            return httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "type": "oracle_cards",
                            "updated_at": self.updated_at,
                            "jsonl_download_uri": ORACLE_URL,
                        },
                        {
                            "type": "default_cards",
                            "updated_at": self.updated_at,
                            "download_uri": DEFAULT_URL,
                        },
                    ]
                },
            )
        if url == ORACLE_URL:
            if self.fail_oracle:
                return httpx.Response(500)
            return httpx.Response(200, content=self.oracle_body)
        if url == DEFAULT_URL:
            return httpx.Response(200, content=self.default_body)
        if url == SETS_URL and self.sets is not None:
            return httpx.Response(200, json={"data": self.sets})
        return httpx.Response(404)


@pytest.fixture
def cli(conn, db_url, monkeypatch, tmp_path, ingest_script):
    """Run the script's `main(argv)` against the test DB and a FakeScryfall."""
    monkeypatch.setenv("DATABASE_URL", db_url)

    temp_dirs: list[Path] = []
    real_mkdtemp = tempfile.mkdtemp

    def tracked_mkdtemp(**kwargs):
        path = real_mkdtemp(dir=tmp_path, **kwargs)
        temp_dirs.append(Path(path))
        return path

    monkeypatch.setattr(ingest_script.tempfile, "mkdtemp", tracked_mkdtemp)

    state = SimpleNamespace(scryfall=FakeScryfall(), temp_dirs=temp_dirs)

    def fake_client(**kwargs):
        return httpx.Client(transport=httpx.MockTransport(state.scryfall.handler), **kwargs)

    monkeypatch.setattr(
        ingest_script, "httpx", SimpleNamespace(Client=fake_client, Timeout=httpx.Timeout)
    )

    def run(*argv: str) -> Script:
        return Script(ingest_script.main(list(argv)))

    state.run = run
    return state


SYNCED_THREE = Run(status="success", cards_seen=3, cards_inserted=3, cards_removed=0, error=None)


def _runs(conn) -> list[Run]:
    rows = conn.execute(
        "SELECT status, cards_seen, cards_inserted, cards_removed, error FROM sync_runs ORDER BY id"
    ).fetchall()
    return [Run(*row) for row in rows]


def test_full_run(cli, conn):
    assert cli.run() == Script.SUCCEEDED
    assert count(conn, "cards") == 3  # token skipped
    assert _runs(conn) == [SYNCED_THREE]
    price = conn.execute("SELECT prices_usd FROM cards WHERE name = 'Sol Ring'").fetchone()[0]
    assert str(price) == "0.89"  # the price pass ran and kept the cheapest printing
    assert cli.scryfall.requested == [
        MANIFEST_URL,
        ORACLE_URL,
        MANIFEST_URL,
        DEFAULT_URL,
        SETS_URL,
    ]
    codes = conn.execute("SELECT set_code, collector_number FROM printings ORDER BY 1").fetchall()
    assert codes == [("c21", "263"), ("cmm", "400")]
    assert value(conn, "SELECT printings_seen FROM sync_runs") == 2
    # the card browser's slim views were rebuilt from the new rows
    assert count(conn, "browse_cards") == 3
    assert count(conn, "browse_printings") == 2


def test_the_required_login_runs(cli, conn):
    login = conn.execute("SELECT session_user").fetchone()[0]
    assert cli.run("--require-login", login) == Script.SUCCEEDED
    assert len(_runs(conn)) == 1


def test_any_other_login_is_refused_before_anything_happens(cli, conn, caplog):
    assert cli.run("--require-login", "someone_else", "--force") == Script.REFUSED
    assert cli.scryfall.requested == []  # not even the manifest
    assert _runs(conn) == []
    assert count(conn, "cards") == 0
    assert "refusing to run" in caplog.text


def test_set_role_does_not_disguise_the_login(conn, ingest_script):
    login = conn.execute("SELECT session_user").fetchone()[0]
    conn.execute("SET ROLE mtg_app")
    try:
        assert not ingest_script.login_is(conn, "mtg_app")
        assert ingest_script.login_is(conn, login)
    finally:
        conn.execute("RESET ROLE")


def test_the_daily_job_requires_the_restricted_login():
    root = Path(__file__).resolve().parents[2]
    workflow = (root / ".github/workflows/sync_scryfall.yml").read_text()
    assert "ingest_scryfall.py --require-login mtg_app" in workflow


def test_sends_scryfall_identification_headers(cli):
    cli.run("--skip-prices")
    for headers in cli.scryfall.headers:
        assert headers["user-agent"].startswith("mtg_deckbuilder/")
        assert headers["accept"] == "application/json"


def test_skip_prices_writes_no_prices_or_printings(cli, conn):
    assert cli.run("--skip-prices") == Script.SUCCEEDED
    assert DEFAULT_URL in cli.scryfall.requested  # still read: it decides which cards are real
    assert count(conn, "printings") == 0
    price = conn.execute("SELECT prices_usd FROM cards WHERE name = 'Sol Ring'").fetchone()[0]
    assert str(price) == "1.49"  # the oracle file's own price, not the cheapest printing


def _serve(cli, oracle: list[dict], printings: list[dict]) -> None:
    cli.scryfall.oracle_body = gzip.compress("\n".join(json.dumps(c) for c in oracle).encode())
    cli.scryfall.default_body = json.dumps(printings).encode()


def test_a_real_card_shown_by_a_memorabilia_printing_is_kept(cli, conn):
    """2026-12-15: Scryfall made a Collector's Edition-style reprint Tundra's representative;
    skipping on that printing's set type deleted 244 real cards."""
    tundra = sample(SOL_RING, name="Tundra", set_type="memorabilia")
    hero = sample(
        DELVER, name="The Harvester", set_type="memorabilia", type_line="Hero", card_faces=None
    )
    _serve(
        cli,
        [tundra, hero],
        [
            printing(tundra, "ced", "1", set_type="memorabilia"),
            printing(tundra, "lea", "283", set_type="core"),  # a real game printing
            printing(hero, "thp1", "1", set_type="memorabilia"),  # its only printing
        ],
    )
    assert cli.run() == Script.SUCCEEDED
    names = {r[0] for r in conn.execute("SELECT name FROM cards").fetchall()}
    assert names == {"Tundra"}
    codes = conn.execute("SELECT set_code FROM printings").fetchall()
    assert codes == [("lea",)]  # the memorabilia printing is not a printing we store


def test_a_run_that_would_remove_many_cards_is_refused(cli, conn, monkeypatch, ingest_script):
    cards = [
        sample(SOL_RING, name=f"Card {n}", oracle_id=f"00000000-0000-4000-8000-{n:012d}")
        for n in range(20)
    ]
    _serve(cli, cards, [printing(c, "set", str(n)) for n, c in enumerate(cards)])
    assert cli.run() == Script.SUCCEEDED
    monkeypatch.setattr(ingest_script.repo, "MAX_CARDS_REMOVED_PER_RUN", 1)
    _serve(cli, cards[:18], [printing(c, "set", str(n)) for n, c in enumerate(cards[:18])])
    # 2 to remove > limit 1 (18 of 20 passes the 90% guard)
    assert cli.run("--force") == Script.FAILED
    assert count(conn, "cards") == 20
    error = conn.execute("SELECT error FROM sync_runs ORDER BY id DESC LIMIT 1").fetchone()[0]
    assert "would remove 2 cards" in error and "--allow-mass-removal" in error
    assert cli.run("--force", "--allow-mass-removal") == Script.SUCCEEDED
    assert count(conn, "cards") == 18


def test_unchanged_bulk_file_is_not_downloaded_again(cli, conn):
    cli.run("--skip-prices")
    cli.scryfall.requested.clear()
    assert cli.run("--skip-prices") == Script.SUCCEEDED
    assert cli.scryfall.requested == [
        MANIFEST_URL,
        SETS_URL,
    ]  # checked the date, downloaded no cards
    assert len(_runs(conn)) == 1  # and recorded no new run


def test_force_downloads_an_unchanged_file(cli):
    cli.run("--skip-prices")
    cli.scryfall.requested.clear()
    assert cli.run("--skip-prices", "--force") == Script.SUCCEEDED
    assert ORACLE_URL in cli.scryfall.requested


def _sets(conn) -> list[tuple]:
    return conn.execute("SELECT code, name FROM sets ORDER BY code").fetchall()


def test_every_run_updates_the_sets_even_without_new_cards(cli, conn):
    cli.run()
    assert _sets(conn) == [("c21", "Commander 2021"), ("cmm", "Commander Masters")]
    cli.scryfall.sets += [{"code": "new", "name": "Just Announced", "set_type": "expansion"}]
    cli.scryfall.sets[0]["name"] = "Commander (2021)"
    assert cli.run() == Script.SUCCEEDED
    assert _sets(conn) == [
        ("c21", "Commander (2021)"),
        ("cmm", "Commander Masters"),
        ("new", "Just Announced"),
    ]
    cli.scryfall.sets = [{"no": "code"}, *(cli.scryfall.sets * 10)[:1]]  # cut short
    assert cli.run() == Script.FAILED
    assert len(_sets(conn)) == 3


def test_without_the_sets_the_cards_are_still_updated(cli, conn, caplog):
    cli.scryfall.sets = None
    assert cli.run() == Script.FAILED  # so the daily job emails
    assert _runs(conn) == [SYNCED_THREE]
    assert "updating the list of sets failed" in caplog.text


def test_failed_download_records_a_failed_run(cli, conn):
    cli.scryfall.fail_oracle = True
    assert cli.run() == Script.FAILED
    [run] = _runs(conn)
    assert run.status == "failed"
    assert "HTTPStatusError" in run.error
    assert count(conn, "cards") == 0


@pytest.mark.parametrize("fail", [False, True])
def test_temp_files_are_always_removed(cli, fail):
    cli.scryfall.fail_oracle = fail
    cli.run()
    assert cli.temp_dirs and not any(d.exists() for d in cli.temp_dirs)


def test_missing_database_url_exits_2(cli, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "")
    assert cli.run() == Script.REFUSED
    assert cli.scryfall.requested == []


def test_needs_no_api_keys(cli, monkeypatch):
    for key in ("ANTHROPIC_API_KEY", "GEMINI_API_KEY"):
        monkeypatch.delenv(key, raising=False)
    assert cli.run("--skip-prices") == Script.SUCCEEDED


def test_every_run_logs_the_database_size(cli, caplog):
    """The daily job's log is where the trend toward Supabase's 500 MB shows."""
    caplog.set_level("INFO", logger="ingest_scryfall")
    assert cli.run() == Script.SUCCEEDED  # a full sync
    assert cli.run() == Script.SUCCEEDED  # nothing new: returns early
    sizes = [r.getMessage() for r in caplog.records if r.getMessage().startswith("database size:")]
    assert len(sizes) == 2
    assert all(m.endswith(" MB") and int(m.split()[2]) > 0 for m in sizes)
