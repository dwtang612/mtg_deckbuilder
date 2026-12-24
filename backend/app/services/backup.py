"""Backups of what cannot be fetched again (Phase 9b): collections, their value history,
usernames, friends, trades, the prices and legality changes we recorded, and which email address
each player ID belongs to. Scryfall's data is left out, except the cards and printings those rows
point to, so that a backup can be restored on its own. Passwords are never in it.

One .tar.gz: a CSV per table and a manifest with the number of rows and a checksum of each. It is
read in one transaction, so all of it is from the same moment.
"""

from __future__ import annotations

import hashlib
import io
import json
import tarfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import psycopg
from psycopg import sql

VERSION = 1
_OWNED = (
    "SELECT scryfall_id FROM public.inventory_items"
    " UNION SELECT scryfall_id FROM public.owned_prices"
    " UNION SELECT scryfall_id FROM public.trade_items"
)
# Table -> which of its rows; in the order they can be put back (cards before their printings).
TABLES = {
    "cards": f"""oracle_id IN (SELECT oracle_id FROM public.legality_changes UNION
        SELECT oracle_id FROM public.printings WHERE scryfall_id IN ({_OWNED}))""",
    "printings": f"scryfall_id IN ({_OWNED})",
    "inventory_items": "true",
    "collection_values": "true",
    "owned_prices": "true",
    "legality_changes": "true",
    "players": "true",
    "friendships": "true",
    "blocks": "true",
    "trades": "true",
    "trade_items": "true",
}
# 2026-12-23 and 24; a backup made before then is still good without them.
ADDED_LATER = {"players", "friendships", "blocks", "trades", "trade_items"}
_ORDER = {  # else the first two
    "legality_changes": "id",
    "inventory_items": "1, 2, 3, 4, 5",
    "trade_items": "1, 2, 3, 4, 5, 6",
}
ACCOUNTS = "accounts"  # not a table of ours: Supabase's users, ID and email only


class BackupError(Exception):
    """The backup is incomplete, damaged, or may not be restored here."""


def _columns(conn: psycopg.Connection, table: str) -> list[str]:
    """Every column a restore can fill in: not the generated ones, nor numbering of our own."""
    rows = conn.execute(
        "SELECT attname FROM pg_attribute WHERE attrelid = %s::regclass AND attnum > 0"
        " AND NOT attisdropped AND attgenerated = '' AND attidentity = '' ORDER BY attnum",
        (f"public.{table}",),
    ).fetchall()
    return [r[0] for r in rows]


def _copy_out(conn: psycopg.Connection, query: sql.Composable) -> tuple[bytes, int]:
    out = io.BytesIO()
    with conn.cursor() as cur:
        copying = sql.SQL("COPY ({}) TO STDOUT (FORMAT csv, HEADER)").format(query)
        with cur.copy(copying) as copy:
            for chunk in copy:
                out.write(chunk)
        return out.getvalue(), cur.rowcount


def write_backup(conn: psycopg.Connection, path: Path, now: datetime | None = None) -> dict:
    """Write the backup and return the number of rows of each part."""
    files: dict[str, bytes] = {}
    parts: dict[str, dict[str, Any]] = {}
    with conn.transaction():
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        queries = {
            table: sql.SQL("SELECT {} FROM {} WHERE " + rows + " ORDER BY {}").format(
                sql.SQL(", ").join(map(sql.Identifier, _columns(conn, table))),
                sql.Identifier("public", table),
                sql.SQL(_ORDER.get(table, "1, 2")),
            )
            for table, rows in TABLES.items()
        }
        queries[ACCOUNTS] = sql.SQL("SELECT * FROM app_private.backup_accounts() ORDER BY id")
        for name, query in queries.items():
            files[name], count = _copy_out(conn, query)
            parts[name] = {"rows": count, "sha256": hashlib.sha256(files[name]).hexdigest()}
    manifest = {
        "version": VERSION,
        "taken_at": (now or datetime.now(UTC)).isoformat(timespec="seconds"),
        "parts": parts,
    }
    with tarfile.open(path, "w:gz") as tar:
        for name, data in [
            ("manifest.json", json.dumps(manifest, indent=2).encode()),
            *((f"{name}.csv", data) for name, data in files.items()),
        ]:
            info = tarfile.TarInfo(name)
            info.size, info.mode = len(data), 0o600
            tar.addfile(info, io.BytesIO(data))
    return {name: part["rows"] for name, part in parts.items()}


def read_backup(path: Path) -> tuple[dict, dict[str, bytes]]:
    """The manifest and each part, read into memory (nothing is unpacked to disk) and checked."""
    try:
        with tarfile.open(path, "r:gz") as tar:
            files = {m.name: tar.extractfile(m).read() for m in tar if m.isfile()}
        manifest = json.loads(files["manifest.json"])
        parts = manifest["parts"]
    except (tarfile.TarError, OSError, EOFError, KeyError, ValueError, TypeError) as exc:
        raise BackupError("this file is damaged, or is not one of our backups") from exc
    if manifest.get("version") != VERSION:
        raise BackupError("this backup was made by another version of the project")
    data = {}
    for name in (*TABLES, ACCOUNTS):
        if name in ADDED_LATER and name not in parts:
            continue
        content = files.get(f"{name}.csv")
        if (
            content is None
            or name not in parts
            or hashlib.sha256(content).hexdigest() != parts[name]["sha256"]
        ):
            raise BackupError(f"the backup is damaged: {name} is missing or changed")
        data[name] = content
    return manifest, data


def restore_backup(conn: psycopg.Connection, path: Path) -> dict[str, int]:
    """Put a backup into an empty database that has our schema: all of it or nothing. Never into one
    that holds anything, so it cannot overwrite live data. Accounts go to a table of their own,
    app_private.restored_accounts; see `match_accounts`."""
    manifest, data = read_backup(path)
    restored: dict[str, int] = {}
    with conn.transaction():
        for table in TABLES:
            found = sql.SQL("SELECT EXISTS (SELECT 1 FROM {})").format(
                sql.Identifier("public", table)
            )
            if conn.execute(found).fetchone()[0]:
                raise BackupError(f"refusing to restore: {table} already holds data")
        conn.execute(
            "CREATE TABLE IF NOT EXISTS app_private.restored_accounts"
            " (id uuid PRIMARY KEY, email text)"
        )
        conn.execute("TRUNCATE app_private.restored_accounts")
        targets = {t: sql.Identifier("public", t) for t in TABLES}
        targets[ACCOUNTS] = sql.Identifier("app_private", "restored_accounts")
        for name, target in targets.items():
            if name not in data:
                continue
            header = data[name].split(b"\n", 1)[0].decode()
            copying = sql.SQL("COPY {} ({}) FROM STDIN (FORMAT csv, HEADER)").format(
                target, sql.SQL(", ").join(map(sql.Identifier, header.split(",")))
            )
            with conn.cursor() as cur:
                with cur.copy(copying) as copy:
                    copy.write(data[name])
                restored[name] = cur.rowcount
            if restored[name] != manifest["parts"][name]["rows"]:
                raise BackupError(f"{name}: not every row came back")
    return restored


def match_accounts(conn: psycopg.Connection) -> int:
    """After moving to a new Supabase project, where everyone signs up again and gets a new ID:
    give each restored collection and username to the confirmed account with the same email
    address. Returns how many players were matched; safe to run again as more of them return."""
    with conn.transaction():
        pairs = conn.execute(
            "SELECT r.id, u.id FROM app_private.restored_accounts r"
            " JOIN auth.users u ON lower(u.email) = lower(r.email)"
            " WHERE u.email_confirmed_at IS NOT NULL AND u.id <> r.id"
            " AND (EXISTS (SELECT 1 FROM public.inventory_items i WHERE i.user_id = r.id)"
            "   OR EXISTS (SELECT 1 FROM public.collection_values v WHERE v.user_id = r.id)"
            "   OR EXISTS (SELECT 1 FROM public.players p WHERE p.user_id = r.id))"
            " AND NOT EXISTS (SELECT 1 FROM public.inventory_items i WHERE i.user_id = u.id)"
        ).fetchall()
        for old, new in pairs:
            conn.execute("DELETE FROM public.collection_values WHERE user_id = %s", (new,))
            conn.execute(  # a new name gives way to the old one, if there is an old one
                "DELETE FROM public.players WHERE user_id = %s"
                " AND EXISTS (SELECT 1 FROM public.players WHERE user_id = %s)",
                (new, old),
            )
            for table in ("inventory_items", "collection_values", "players"):
                move = sql.SQL("UPDATE {} SET user_id = %s WHERE user_id = %s")
                conn.execute(move.format(sql.Identifier("public", table)), (new, old))
    return len(pairs)
