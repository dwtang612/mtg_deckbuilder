"""Restore a backup made by scripts/backup_database.py.

Practice, which touches no real data: restores into a new scratch database next to DATABASE_URL,
counts what came back, and drops it again:

    uv run --project backend python scripts/restore_backup.py FILE --practice

For real, into an EMPTY database (it refuses any other), logged in as its owner. Then run the
Scryfall sync, which fills in every other card:

    RESTORE_DATABASE_URL=... uv run --project backend python scripts/restore_backup.py FILE

If Supabase's accounts were lost too, players sign up again with the same email address; add
--match-accounts instead of FILE to give them their collections back.
"""

from __future__ import annotations

import argparse
import logging
import os
import sys
from pathlib import Path

import psycopg
from psycopg import sql
from psycopg.conninfo import make_conninfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.config import REPO_ROOT, get_settings  # noqa: E402
from app.services.backup import (  # noqa: E402
    BackupError,
    match_accounts,
    read_backup,
    restore_backup,
)

log = logging.getLogger("restore_backup")
SCRATCH = "deckwright_restore_practice"


def restore(url: str, file: Path) -> None:
    with psycopg.connect(url, autocommit=True, connect_timeout=15) as conn:
        conn.execute((REPO_ROOT / "db" / "schema.sql").read_text())  # safe to repeat
        rows = restore_backup(conn, file)
        conn.execute("SELECT app_private.refresh_browse()")
    log.info("restored: %s", ", ".join(f"{count} {name}" for name, count in rows.items()))


def practise(url: str, file: Path) -> None:
    name = sql.Identifier(SCRATCH)
    with psycopg.connect(url, autocommit=True, connect_timeout=15) as admin:
        # Fails if a database of that name exists: this script only ever drops its own.
        admin.execute(sql.SQL("CREATE DATABASE {}").format(name))
        try:
            restore(make_conninfo(url, dbname=SCRATCH), file)
        finally:
            admin.execute(sql.SQL("DROP DATABASE {}").format(name))
    log.info("practice restore worked; the scratch database is gone again")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("file", type=Path, nargs="?")
    how = parser.add_mutually_exclusive_group()
    how.add_argument(
        "--practice", action="store_true", help="into a scratch database, then drop it"
    )
    how.add_argument("--match-accounts", action="store_true", help="see above; takes no file")
    args = parser.parse_args(argv)
    if (args.file is None) != args.match_accounts:
        parser.error("give a backup file, or --match-accounts on its own")
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    setting = "DATABASE_URL" if args.practice else "RESTORE_DATABASE_URL"
    url = get_settings().database_url if args.practice else os.getenv(setting)
    if not url:
        log.error("%s is not set", setting)
        return 2
    try:
        if args.match_accounts:
            with psycopg.connect(url, autocommit=True, connect_timeout=15) as conn:
                log.info("%d players have their collections back", match_accounts(conn))
            return 0
        log.info("backup taken at %s", read_backup(args.file)[0]["taken_at"])
        (practise if args.practice else restore)(url, args.file)
    except BackupError as exc:
        log.error("%s", exc)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
