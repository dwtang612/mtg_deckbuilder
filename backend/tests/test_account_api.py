"""GET /api/me end to end: the user comes from a verified Supabase token and nowhere else."""

from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from app import auth, db
from app.main import app
from tests.fake_supabase import ISSUER, SUPABASE_URL, USER_ID, FakeSupabase


@pytest.fixture
def supa() -> FakeSupabase:
    return FakeSupabase()


@pytest.fixture
def client(conn, db_url, supa, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("SUPABASE_URL", SUPABASE_URL + "/")  # trailing slash is tolerated
    auth.reset_signing_keys()
    auth._keys_by_url[f"{ISSUER}/.well-known/jwks.json"] = auth.SigningKeys(
        f"{ISSUER}/.well-known/jwks.json", supa.fetch
    )
    db.close_pool()
    with TestClient(app) as c:
        yield c
    db.close_pool()
    auth.reset_signing_keys()


def me(client, token: str | None, **kwargs):
    headers = {"Authorization": f"Bearer {token}"} if token is not None else {}
    return client.get("/api/me", headers=headers, **kwargs)


def test_signed_in_user_is_returned(client, supa):
    resp = me(client, supa.token())
    assert resp.status_code == 200
    assert resp.json() == {
        "user_id": USER_ID,
        "email": "player@example.com",
        "username": None,
        "username_locked_until": None,
        "friend_requests": 0,
        "trade_offers": 0,
    }


def test_the_user_id_comes_only_from_the_token(client, supa):
    other = "00000000-0000-4000-8000-000000000001"
    client.cookies.set("user_id", other)
    resp = me(client, supa.token(), params={"user_id": other})
    assert resp.json()["user_id"] == USER_ID


def test_no_token_is_401_with_a_bearer_challenge(client):
    resp = me(client, None)
    assert resp.status_code == 401
    assert resp.headers["www-authenticate"] == "Bearer"
    assert resp.json()["detail"] == "Sign in required."


@pytest.mark.parametrize("bad", ["expired", "wrong_project", "garbage"])
def test_bad_tokens_get_one_plain_message(client, supa, bad):
    token = {
        "expired": supa.token(exp=1),
        "wrong_project": supa.token(iss="https://other.supabase.co/auth/v1"),
        "garbage": "not.a.token",
    }[bad]
    resp = me(client, token)
    assert resp.status_code == 401
    assert resp.json()["detail"] == "Your sign-in is invalid or has expired. Sign in again."


def test_not_configured_is_503(client, supa, monkeypatch):
    monkeypatch.delenv("SUPABASE_URL")
    resp = me(client, supa.token())
    assert resp.status_code == 503
    assert supa.fetches == 0


def test_supabase_unreachable_is_503(client, supa):
    supa.down = True
    assert me(client, supa.token()).status_code == 503


def test_https_is_required_when_configured(client, supa, monkeypatch):
    monkeypatch.setenv("REQUIRE_HTTPS", "true")
    resp = me(client, supa.token())
    assert resp.status_code == 400
    assert supa.fetches == 0  # refused before the token was even read


def test_rate_limited_before_the_token_is_checked(client, supa, monkeypatch):
    monkeypatch.setenv("FREE_RATE_LIMIT_PER_MINUTE", "2")
    codes = [me(client, supa.token()).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


def test_tokens_never_reach_logs_or_responses(client, supa, caplog):
    caplog.set_level(logging.DEBUG)
    good = supa.token()
    bad = supa.token(exp=1)
    bodies = [me(client, t).text for t in (good, bad, good + "x", "SENTINELTOKEN")]
    supa.down = True
    auth.reset_signing_keys()
    bodies.append(me(client, good).text)
    logged = "\n".join(f"{r.getMessage()} {r.args!r} {r.exc_text or ''}" for r in caplog.records)
    for token in (good, bad, "SENTINELTOKEN"):
        assert token not in logged
        assert all(token not in b for b in bodies)


def test_docs_offer_a_sign_in_field_only_where_it_is_used(client):
    spec = client.get("/openapi.json").json()
    assert "SupabaseSignIn" in spec["components"]["securitySchemes"]
    assert spec["paths"]["/api/me"]["get"]["security"] == [{"SupabaseSignIn": []}]
    for path in ("/api/cards/names", "/api/sets/timeline", "/api/printings"):
        assert "security" not in spec["paths"][path]["get"]


# --- usernames -----------------------------------------------------------------------------

OTHER_ID = "22222222-2222-4222-8222-222222222222"


def choose(client, token: str, username: str, **extra):
    headers = {"Authorization": f"Bearer {token}"}
    return client.post("/api/me/username", json={"username": username, **extra}, headers=headers)


def test_a_username_can_be_changed_once_a_year(client, supa, conn):
    def free(name: str) -> bool:
        resp = choose(client, supa.token(), name)
        assert resp.status_code in (200, 409)
        if resp.status_code == 409:
            assert resp.json() == {"detail": "You can change your username once a year."}
        return resp.status_code == 200

    def changed(ago: str) -> None:
        conn.execute(
            "UPDATE players SET changed_on = ((now() AT TIME ZONE 'UTC')::date - %s::interval)",
            (ago,),
        )

    first = {"username": "Card_Shark7", "username_locked_until": None}
    assert choose(client, supa.token(), "Card_Shark7").json() == first
    assert choose(client, supa.token(), "Card_Shark7").json() == first  # nothing used up
    assert free("Second_Name")  # the first change may come at any time
    now = me(client, supa.token()).json()
    until = conn.execute(
        "SELECT (changed_on + interval '1 year')::date::text FROM players"
    ).fetchone()[0]
    assert (now["username"], now["username_locked_until"]) == ("Second_Name", until)
    assert not free("Third_Name") and not free("Card_Shark7") and not free("second_name")
    assert free("Second_Name")  # not a change
    changed("360 days")
    assert not free("Third_Name")
    changed("367 days")
    assert me(client, supa.token()).json()["username_locked_until"] is None
    assert free("Third_Name") and not free("Fourth_Name")


def test_an_old_username_stays_its_owners_until_the_next_change(client, supa, conn):
    other = supa.token(sub=OTHER_ID)
    for name in ("Card_Shark7", "Second_Name"):
        assert choose(client, supa.token(), name).status_code == 200
    assert choose(client, other, "card_shark7").status_code == 409
    conn.execute("UPDATE players SET changed_on = changed_on - 367")
    assert choose(client, supa.token(), "Third_Name").status_code == 200
    assert choose(client, other, "second_name").status_code == 409
    assert choose(client, other, "card_shark7").status_code == 200


def test_two_players_asking_at_once_cannot_both_get_a_name(client, supa, conn):
    tokens = [supa.token(sub=f"00000000-0000-4000-8000-{n:012d}") for n in range(8)]
    with ThreadPoolExecutor(8) as pool:
        answers = list(pool.map(lambda t: choose(client, t, "Card_Shark7").status_code, tokens))
    assert sorted(answers) == [200] + [409] * 7


def test_a_username_belongs_to_one_player_whatever_the_capitals(client, supa, conn):
    other = supa.token(sub=OTHER_ID, email="other@example.com")
    assert choose(client, supa.token(), "Card_Shark7").status_code == 200
    taken = choose(client, other, "CARD_shark7")
    assert taken.status_code == 409
    assert taken.json() == {"detail": "That username is not available. Try another."}
    assert me(client, other).json()["username"] is None
    assert conn.execute("SELECT count(*) FROM players").fetchone()[0] == 1


@pytest.mark.parametrize("name", ["admin", "Deck_Wright", "__SUPPORT__"])
def test_names_that_would_pass_for_ours_are_not_available(client, supa, name):
    assert choose(client, supa.token(), name).status_code == 409


@pytest.mark.parametrize(
    "bad", ["ab", "a" * 21, "two words", "me@example.com", "h\u00e9ros", "name\n", "<b>x</b>", ""]
)
def test_other_usernames_are_refused_without_repeating_them(client, supa, conn, bad):
    resp = choose(client, supa.token(), bad)
    assert resp.status_code == 422
    assert not bad or bad not in resp.text
    assert conn.execute("SELECT count(*) FROM players").fetchone()[0] == 0


def test_a_username_is_only_ever_set_for_the_player_in_the_token(client, supa, conn):
    assert choose(client, supa.token(), "Card_Shark7", user_id=OTHER_ID).status_code == 422
    assert client.post("/api/me/username", json={"username": "Card_Shark7"}).status_code == 401
    assert conn.execute("SELECT count(*) FROM players").fetchone()[0] == 0


def test_no_route_sends_one_player_anothers_email_address(client, supa, conn):
    """Our tables hold no address at all, so none can slip into an answer later; and nothing a
    player can ask for today mentions the other one."""
    columns = conn.execute(
        "SELECT table_name, column_name FROM information_schema.columns"
        " WHERE table_schema = 'public' AND column_name ILIKE '%mail%'"
    ).fetchall()
    assert columns == []

    assert choose(client, supa.token(), "Card_Shark7").status_code == 200
    headers = {"Authorization": f"Bearer {supa.token(sub=OTHER_ID, email='other@example.com')}"}
    asked = 0
    for path, methods in client.get("/openapi.json").json()["paths"].items():
        if "security" not in methods.get("get", {}):
            continue
        about_them = path.startswith("/api/friends/collection")
        resp = client.get(
            path.replace("{oracle_id}", OTHER_ID),
            params={"username": "Card_Shark7", "q": "ring"} if about_them else {"q": "ring"},
            headers=headers,
        )
        # The two are not friends, so the routes about somebody else refuse.
        assert resp.status_code == (404 if about_them else 200), path
        assert "player@example.com" not in resp.text and USER_ID not in resp.text, path
        asked += 1
    assert asked >= 5


# --- deleting the account ------------------------------------------------------------------


@pytest.fixture
def with_account(client, conn, supa):
    """A stand-in Supabase user row for the signed-in user, plus one for someone else."""
    conn.execute(
        "CREATE SCHEMA IF NOT EXISTS auth;"
        " CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text);"
        " TRUNCATE auth.users CASCADE"
    )
    conn.execute("INSERT INTO auth.users VALUES (%s, 'player@example.com')", (USER_ID,))
    conn.execute(
        "INSERT INTO auth.users VALUES ('22222222-2222-4222-8222-222222222222', 'x@example.com')"
    )
    return client


def test_delete_account_needs_the_exact_confirmation(with_account, supa, conn):
    headers = {"Authorization": f"Bearer {supa.token()}"}
    assert with_account.delete("/api/me", headers=headers).status_code == 422
    resp = with_account.delete("/api/me", params={"confirm": "yes"}, headers=headers)
    assert resp.status_code == 400
    assert conn.execute("SELECT count(*) FROM auth.users").fetchone()[0] == 2


def test_delete_account_removes_the_token_users_account_only(with_account, supa, conn):
    choose(with_account, supa.token(), "Card_Shark7")
    choose(with_account, supa.token(sub=OTHER_ID), "Someone_Else")
    resp = with_account.delete(
        "/api/me",
        params={"confirm": "delete-my-account", "user_id": "22222222-2222-4222-8222-222222222222"},
        headers={"Authorization": f"Bearer {supa.token()}"},
    )
    assert resp.json() == {"deleted_entries": 0, "account_deleted": True}
    left = conn.execute("SELECT id::text FROM auth.users").fetchall()
    assert left == [("22222222-2222-4222-8222-222222222222",)]
    assert conn.execute("SELECT username FROM players").fetchall() == [("Someone_Else",)]


def test_delete_account_needs_sign_in(with_account):
    resp = with_account.delete("/api/me", params={"confirm": "delete-my-account"})
    assert resp.status_code == 401
