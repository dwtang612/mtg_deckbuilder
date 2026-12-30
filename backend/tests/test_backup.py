"""Backups: everything that cannot be fetched again comes back exactly, and nothing else does."""

from __future__ import annotations

import importlib.util
import tarfile
from datetime import UTC, datetime

import psycopg
import pytest

from app.config import REPO_ROOT
from app.ingest.repository import sync_printings, upsert_cards
from app.ingest.scryfall_mapping import map_card, map_printing
from app.services import backup
from app.services.backup import (
    TABLES,
    BackupError,
    match_accounts,
    read_backup,
    restore_backup,
    write_backup,
)
from tests.readable import Script, count
from tests.scryfall_samples import SOL_RING, printing
from tests.test_privileges import ME, YOU, as_role, auth_users  # noqa: F401

NOW = datetime(2026, 12, 23, 12, tzinfo=UTC)
SECRET = "a-password-hash-that-must-stay-put"


@pytest.fixture
def full(auth_users):  # noqa: F811
    """Two players with collections, history, and a card nobody owns."""
    conn = auth_users
    conn.execute(
        "ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email_confirmed_at timestamptz,"
        " ADD COLUMN IF NOT EXISTS encrypted_password text"
    )
    conn.execute(
        "UPDATE auth.users SET email_confirmed_at = now(), encrypted_password = %s", (SECRET,)
    )
    upsert_cards(conn, [map_card({**SOL_RING, "oracle_id": YOU, "name": "Nobody's Card"})], {})
    sync_printings(
        conn,
        [
            map_printing(printing(SOL_RING, "c21", "263")),
            map_printing(printing(SOL_RING, "cmm", "400")),
        ],
        0,
    )
    conn.execute(
        "INSERT INTO inventory_items (user_id, scryfall_id, finish, condition, language, quantity,"
        " paid_copies, paid_usd) SELECT %s, scryfall_id, 'foil', 'LP', 'fr', 3, 2, 10.55"
        " FROM printings WHERE set_code = 'c21'",
        (ME,),
    )
    conn.execute(
        "INSERT INTO collection_values VALUES (%s, '2026-12-22', 9.5, 10.55, NULL, 0, 5, 1, 0),"
        " (%s, '2026-12-23', 12, 10.55, 1.45, 2, 5, 1, 1)",
        (ME, ME),
    )
    conn.execute(
        "INSERT INTO players"
        " VALUES (%s, 'Card_Shark7', '2026-12-23', 'Old_Name', '2026-12-23', true)",
        (ME,),
    )
    conn.execute("INSERT INTO players VALUES (%s, 'Someone_Else', '2026-12-23')", (YOU,))
    conn.execute("INSERT INTO friendships VALUES (%s, %s, '2026-12-23', '2026-12-24')", (YOU, ME))
    conn.execute("INSERT INTO blocks VALUES (%s, %s, '2026-12-24')", (ME, YOU))
    conn.execute(
        "WITH t AS (INSERT INTO trades (starter, other, status, cash_usd, expires_at,"
        " other_confirmed)"
        " VALUES (%s, %s, 'accepted', 2.5, '2027-01-07', true) RETURNING id)"
        " INSERT INTO trade_items SELECT t.id, true, p.scryfall_id, 'foil', 'LP', 'fr', 2, 1.25"
        " FROM t, printings p WHERE set_code = 'c21'",
        (ME, YOU),
    )
    conn.execute(
        "INSERT INTO owned_prices SELECT scryfall_id, '2026-12-21', 1.25, NULL, 0.1"
        " FROM printings WHERE set_code = 'c21'"
    )
    conn.execute(
        "UPDATE cards SET legalities = jsonb_set(legalities, '{commander}', '\"banned\"')"
        " WHERE name = 'Sol Ring'"
    )
    return conn


def contents(conn) -> dict[str, list]:
    """Every row of the player tables, without our own numbering."""
    return {
        t: sorted(
            r[0] for r in conn.execute(f"SELECT (to_jsonb(x) - 'id')::text FROM {t} x").fetchall()
        )
        for t in TABLES
        if t not in ("cards", "printings")
    }


def empty(conn) -> None:
    conn.execute(f"TRUNCATE {', '.join(TABLES)} RESTART IDENTITY")


def script(name: str):
    spec = importlib.util.spec_from_file_location(name, REPO_ROOT / "scripts" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_everything_comes_back_exactly(full, tmp_path):
    before = contents(full)
    assert all(before.values())
    with as_role(full, "mtg_backup"):  # the login the daily job uses
        rows = write_backup(full, tmp_path / "b.tar.gz", NOW)
    assert rows == {
        "cards": 1, "printings": 1, "inventory_items": 3, "collection_values": 2,
        "owned_prices": 1, "legality_changes": 1, "players": 2, "friendships": 1,
        "blocks": 1, "trades": 1, "trade_items": 1, "accounts": 2,
    }  # fmt: skip
    empty(full)
    assert restore_backup(full, tmp_path / "b.tar.gz") == rows
    assert contents(full) == before
    assert full.execute("SELECT name FROM cards").fetchall() == [("Sol Ring",)]
    # and the database is a working one: the next sync carries on from here
    upsert_cards(full, [map_card(SOL_RING)], {})
    sync_printings(full, [map_printing(printing(SOL_RING, "c21", "263"))], 0)
    assert count(full, "legality_changes") == 2


def test_a_backup_holds_no_passwords_and_nothing_else_of_supabases(full, tmp_path):
    write_backup(full, tmp_path / "b.tar.gz", NOW)
    manifest, data = read_backup(tmp_path / "b.tar.gz")
    assert manifest["taken_at"] == "2026-12-23T12:00:00+00:00"
    assert data["accounts"].decode().splitlines() == [
        "id,email", f"{ME},me@example.com", f"{YOU},you@example.com"
    ]  # fmt: skip
    assert SECRET.encode() not in b"".join(data.values())


def test_a_backup_from_before_usernames_can_still_be_restored(full, tmp_path, monkeypatch):
    with monkeypatch.context() as before:
        old = {t: rows for t, rows in TABLES.items() if t not in backup.ADDED_LATER}
        before.setattr(backup, "TABLES", old)
        write_backup(full, tmp_path / "old.tar.gz")
    empty(full)
    assert restore_backup(full, tmp_path / "old.tar.gz")["inventory_items"] == 3
    assert count(full, "players") == 0


def test_a_backup_from_before_private_collections_can_still_be_restored(
    full, tmp_path, monkeypatch
):
    columns = backup._columns
    with monkeypatch.context() as before:
        before.setattr(
            backup,
            "_columns",
            lambda conn, table: [c for c in columns(conn, table) if c != "collection_private"],
        )
        write_backup(full, tmp_path / "old.tar.gz")
    empty(full)
    assert restore_backup(full, tmp_path / "old.tar.gz")["players"] == 2
    assert count(full, "players WHERE collection_private") == 0


def test_a_restore_never_touches_a_database_that_holds_anything(full, tmp_path):
    write_backup(full, tmp_path / "b.tar.gz")
    before = contents(full)
    with pytest.raises(BackupError, match="already holds data"):
        restore_backup(full, tmp_path / "b.tar.gz")
    assert contents(full) == before


def test_a_damaged_backup_is_refused_and_leaves_nothing_half_done(full, tmp_path):
    good = tmp_path / "b.tar.gz"
    write_backup(full, good)
    empty(full)
    (tmp_path / "cut.tar.gz").write_bytes(good.read_bytes()[:-200])
    (tmp_path / "other.tar.gz").write_bytes(b"not a backup")
    with tarfile.open(good) as old, tarfile.open(tmp_path / "changed.tar.gz", "w:gz") as new:
        for member in old:
            content = old.extractfile(member)
            if member.name == "inventory_items.csv":
                text = content.read().replace(b"foil", b"fool")
                (tmp_path / "x").write_bytes(text)
                new.add(tmp_path / "x", member.name)
            else:
                new.addfile(member, content)
    for name in ("cut", "other", "changed"):
        with pytest.raises(BackupError):
            restore_backup(full, tmp_path / f"{name}.tar.gz")
    assert not any(contents(full).values())


def test_the_backup_login_can_read_but_never_change_anything(full):
    with as_role(full, "mtg_backup") as conn:
        for statement in (
            "DELETE FROM inventory_items",
            "UPDATE collection_values SET value_usd = 0",
            "INSERT INTO owned_prices SELECT scryfall_id, '2026-01-01' FROM printings",
            "SELECT encrypted_password FROM auth.users",
            f"SELECT app_private.delete_account('{ME}')",
            "SELECT app_private.refresh_browse()",
        ):
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                conn.execute(statement)


@pytest.mark.parametrize("role", ["mtg_app", "mtg_outsider"])
def test_no_other_login_can_list_the_players(full, role):
    with as_role(full, role) as conn, pytest.raises(psycopg.errors.InsufficientPrivilege):
        conn.execute("SELECT * FROM app_private.backup_accounts()")


def test_players_who_sign_up_again_get_their_own_collection_back(full, tmp_path):
    write_backup(full, tmp_path / "b.tar.gz")
    empty(full)
    restore_backup(full, tmp_path / "b.tar.gz")
    new_me, impostor = (
        "44444444-4444-4444-8444-444444444444",
        "55555555-5555-4555-8555-555555555555",
    )
    full.execute("TRUNCATE auth.users CASCADE")
    full.execute(
        "INSERT INTO auth.users (id, email, email_confirmed_at)"
        " VALUES (%s, 'Me@Example.com', now()),"
        " (%s, 'you@example.com', NULL)",  # has not shown that the address is theirs
        (new_me, impostor),
    )
    full.execute("INSERT INTO players VALUES (%s, 'A_New_Name')", (new_me,))
    assert match_accounts(full) == 1  # one player came back
    names = full.execute("SELECT user_id::text, username FROM players").fetchall()
    assert set(names) == {(new_me, "Card_Shark7"), (YOU, "Someone_Else")}
    pair = full.execute("SELECT requester::text, addressee::text FROM friendships").fetchall()
    assert pair == [(YOU, new_me)]  # friends again, under the new ID
    owners = full.execute("SELECT DISTINCT user_id::text FROM inventory_items").fetchall()
    assert {o for (o,) in owners} == {new_me, YOU}
    assert full.execute("SELECT DISTINCT user_id::text FROM collection_values").fetchall() == [
        (new_me,)
    ]
    assert match_accounts(full) == 0  # safe to run again


def test_the_scripts_back_up_and_practise_a_restore(full, db_url, tmp_path, monkeypatch, caplog):
    monkeypatch.setenv("DATABASE_URL", db_url)
    file = tmp_path / "b.tar.gz"
    assert script("backup_database").main([str(file)]) == Script.SUCCEEDED
    others_may_read_it = bool(file.stat().st_mode & 0o077)
    assert others_may_read_it is False
    before = contents(full)
    with caplog.at_level("INFO"):
        assert script("restore_backup").main([str(file), "--practice"]) == Script.SUCCEEDED
    assert "3 inventory_items" in caplog.text and "example.com" not in caplog.text
    assert contents(full) == before
    practice_databases = "pg_database WHERE datname = 'deckwright_restore_practice'"
    assert count(full, practice_databases) == 0

    file.write_bytes(b"damaged")
    assert script("restore_backup").main([str(file), "--practice"]) == Script.FAILED
    assert count(full, practice_databases) == 0


def test_the_daily_job_refuses_the_wrong_login_and_an_empty_backup(
    conn, db_url, tmp_path, monkeypatch
):
    monkeypatch.setenv("DATABASE_URL", db_url)
    file, me = tmp_path / "b.tar.gz", conn.execute("SELECT session_user").fetchone()[0]
    backup_script = script("backup_database")
    assert backup_script.main([str(file), "--require-login", "mtg_backup"]) == Script.REFUSED
    assert backup_script.main([str(file), "--require-login", me]) == Script.FAILED
    assert not file.exists()
