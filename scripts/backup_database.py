"""Write a backup of the database in DATABASE_URL to a file (backend/app/services/backup.py).

The daily job (.github/workflows/backup_database.yml) runs this. The file holds email addresses and
collections: keep it private, and never in this repository.

    uv run --project backend python scripts/backup_database.py deckwright_backup.tar.gz
"""

from __future__ import annotations

import argparse
import logging
import os
import sys
from pathlib import Path

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.config import get_settings  # noqa: E402
from app.services.backup import write_backup  # noqa: E402

log = logging.getLogger("backup_database")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("file", type=Path)
    parser.add_argument(
        "--require-login",
        metavar="ROLE",
        help="for the hosted database: stop unless logged in as ROLE, and fail if no collection"
        " or no account comes back (a lost permission shows as empty tables, not as an error)",
    )
    args = parser.parse_args(argv)
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    url = get_settings().database_url
    if not url:
        log.error("DATABASE_URL is not set")
        return 2
    os.umask(0o077)  # the file is for its owner's eyes only
    with psycopg.connect(url, autocommit=True, connect_timeout=15) as conn:
        login = conn.execute("SELECT session_user").fetchone()[0]
        if args.require_login and login != args.require_login:
            log.error("refusing to run: logged in as %s, not %s", login, args.require_login)
            return 2
        rows = write_backup(conn, args.file)
    log.info("backup: %s", ", ".join(f"{count} {name}" for name, count in rows.items()))
    log.info("size: %.1f KB", args.file.stat().st_size / 1000)
    if args.require_login and not (rows["inventory_items"] and rows["accounts"]):
        log.error("no collections or no accounts in the backup: check %s's permissions", login)
        args.file.unlink()
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
