"""The real API for the two-browser trade test (`npm run test:trades` in frontend/).

Runs on a throwaway database, `mtg_two_players_test`, as the restricted login the live API uses.
Beside it answers a stand-in for Supabase's sign-in, whose tokens the API checks as it would real
ones. Two made-up players, Ann and Ben, each own a few cards and do not know each other yet.
"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

import psycopg
import uvicorn
from psycopg.conninfo import conninfo_to_dict, make_conninfo
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Mount, Route

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import auth
from app.config import REPO_ROOT, get_settings
from app.ingest.repository import refresh_browse, sync_printings, upsert_cards
from app.ingest.scryfall_mapping import map_card, map_printing
from tests.fake_supabase import ISSUER, SUPABASE_URL, FakeSupabase
from tests.scryfall_samples import SOL_RING, printing, sample

DATABASE = "mtg_two_players_test"
PASSWORD = "made up password"
PLAYERS = {
    "ann@example.test": ("00000000-0000-4000-8000-000000000001", "Ann"),
    "ben@example.test": ("00000000-0000-4000-8000-000000000002", "Ben"),
}
BOLT = sample(SOL_RING, oracle_id="00000000-0000-4000-9000-000000000001", name="Lightning Bolt")
RING = printing(SOL_RING, "c21", "263", prices={"usd": "3.00"})
BOLTS = printing(BOLT, "m10", "146", prices={"usd": "2.00"})
# Who owns how many of what, and what one of them cost: Ann's rings $1.25, Ben's bolts $0.50.
OWNED = [("ann@example.test", RING, 2, "1.25"), ("ben@example.test", BOLTS, 3, "0.50")]


def fresh_database() -> str:
    """An empty database with the two players in it: only on this machine, only by this name."""
    base = conninfo_to_dict(get_settings().database_url or "")
    if base.get("host") not in ("localhost", "127.0.0.1"):
        raise SystemExit("This test makes and empties a database, so only on this machine.")
    with psycopg.connect(make_conninfo(**{**base, "dbname": "postgres"}), autocommit=True) as admin:
        admin.execute(f"DROP DATABASE IF EXISTS {DATABASE} WITH (FORCE)")
        admin.execute(f"CREATE DATABASE {DATABASE}")
    mine = {**base, "dbname": DATABASE}
    with psycopg.connect(make_conninfo(**mine), autocommit=True) as conn:
        conn.execute((REPO_ROOT / "db" / "schema.sql").read_text())
        upsert_cards(conn, [map_card(c) for c in (SOL_RING, BOLT)], {})
        sync_printings(conn, [map_printing(p) for p in (RING, BOLTS)])
        refresh_browse(conn)
        for uid, name in PLAYERS.values():
            conn.execute("INSERT INTO players (user_id, username) VALUES (%s, %s)", (uid, name))
        for email, card, copies, each in OWNED:
            conn.execute(
                "INSERT INTO inventory_items (user_id, scryfall_id, finish, quantity, paid_copies,"
                " paid_usd) VALUES (%s, %s, 'nonfoil', %s, %s, %s::numeric * %s)",
                (PLAYERS[email][0], card["id"], copies, copies, each, copies),
            )
    return make_conninfo(**mine, options="-c role=mtg_app")


def main(port: int, site: str) -> None:
    os.environ.update(
        DATABASE_URL=fresh_database(),
        SUPABASE_URL=SUPABASE_URL,
        ALLOWED_ORIGINS=site,
        FREE_RATE_LIMIT_PER_MINUTE="1000",  # both players share this machine's address
    )
    supabase = FakeSupabase()
    keys = f"{ISSUER}/.well-known/jwks.json"
    auth._keys_by_url[keys] = auth.SigningKeys(keys, supabase.fetch)

    async def sign_in(request: Request) -> JSONResponse:
        asked = json.loads(await request.body())
        found = PLAYERS.get(asked.get("email", ""))
        headers = {"Access-Control-Allow-Origin": site}
        if not found or asked.get("password") != PASSWORD:
            return JSONResponse({"error_code": "invalid_credentials"}, 400, headers)
        user = {
            "id": found[0], "aud": "authenticated", "role": "authenticated",
            "email": asked["email"], "app_metadata": {}, "user_metadata": {},
            "created_at": "2026-01-01T00:00:00Z",
        }  # fmt: skip
        session = {
            "access_token": supabase.token(sub=found[0], email=asked["email"]),
            "token_type": "bearer", "expires_in": 3600, "expires_at": int(time.time()) + 3600,
            "refresh_token": "made_up", "user": user,
        }  # fmt: skip
        return JSONResponse(session, headers=headers)

    from app.main import app, lifespan  # after the settings above

    both = Starlette(
        routes=[Route("/auth/v1/token", sign_in, methods=["POST"]), Mount("/", app)],
        lifespan=lambda _: lifespan(app),
    )
    uvicorn.run(both, host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    main(int(sys.argv[1]), sys.argv[2])
