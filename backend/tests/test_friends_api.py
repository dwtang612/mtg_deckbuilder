"""Friends: who may ask, answer, remove and block, and what the other player gets to know."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import pytest

from app.api import friends
from tests.fake_supabase import USER_ID
from tests.test_account_api import client, supa  # noqa: F401

NAMES = ("Ann", "Ben", "Cat")
IDS = {n: f"00000000-0000-4000-8000-00000000000{i}" for i, n in enumerate(NAMES, 1)}
NOBODY = {"friends": [], "received": [], "sent": [], "blocked": []}


@pytest.fixture
def act(client, supa, conn):  # noqa: F811
    """act("Ann", "request", "Ben") as Ann; act("Ann") reads Ann's lists."""
    for name, uid in IDS.items():
        conn.execute("INSERT INTO players (user_id, username) VALUES (%s, %s)", (uid, name))
    headers = {
        name: {"Authorization": f"Bearer {supa.token(sub=uid, email=f'{name}@example.com')}"}
        for name, uid in IDS.items()
    }

    def run(who: str, what: str = "", whom: str = "", expect: int = 200):
        if what:
            resp = client.post(
                f"/api/friends/{what}", json={"username": whom}, headers=headers[who]
            )
        else:
            resp = client.get("/api/friends", headers=headers[who])
        assert resp.status_code == expect, resp.text
        assert "@example.com" not in resp.text
        assert not any(uid in resp.text for uid in IDS.values())
        body = resp.json()
        if expect != 200:
            return body["detail"]
        return {key: [p["username"] for p in people] for key, people in body.items()}

    run.waiting = lambda who: client.get("/api/me", headers=headers[who]).json()["friend_requests"]
    return run


def test_a_request_is_sent_and_accepted(act):
    assert act("Ann") == NOBODY
    assert act("Ann", "request", "bEN") == NOBODY | {"sent": ["Ben"]}
    assert act("Ann", "request", "Ben") == NOBODY | {"sent": ["Ben"]}  # asking twice
    assert (act.waiting("Ann"), act.waiting("Ben")) == (0, 1)
    assert act("Ben") == NOBODY | {"received": ["Ann"]}
    assert act("Cat") == NOBODY
    assert act("Ann", "accept", "Ben", 404) == "That request is no longer there."  # not by oneself
    assert act("Ben", "accept", "Ann") == NOBODY | {"friends": ["Ann"]}
    assert act("Ann") == NOBODY | {"friends": ["Ben"]}
    assert act.waiting("Ben") == 0
    assert act("Ann", "request", "Ben") == NOBODY | {"friends": ["Ben"]}


def test_asking_someone_who_asked_you_accepts(act):
    act("Ann", "request", "Ben")
    assert act("Ben", "request", "Ann") == NOBODY | {"friends": ["Ann"]}
    assert act("Ann") == NOBODY | {"friends": ["Ben"]}


def test_declining_cancelling_and_removing(act):
    for who in ("Ann", "Ben"):  # taken back, then declined
        act("Ann", "request", "Ben")
        assert act(who, "remove", "Ben" if who == "Ann" else "Ann") == NOBODY
        assert act("Ann") == act("Ben") == NOBODY
    assert act("Ben", "accept", "Ann", 404) == "That request is no longer there."
    act("Ann", "request", "Ben")
    act("Ben", "accept", "Ann")
    assert act("Ann", "remove", "Ben") == act("Ben") == NOBODY


def test_a_third_player_changes_nothing_between_two_others(act):
    act("Ann", "request", "Ben")
    act("Cat", "accept", "Ann", 404)
    act("Cat", "remove", "Ann")
    act("Cat", "block", "Ann")
    assert act("Ben") == NOBODY | {"received": ["Ann"]}


def test_a_blocked_player_cannot_tell(act):
    """To the blocked player, everything looks as if the request was never answered."""
    act("Ann", "request", "Ben")
    unanswered = act("Ann")
    assert act("Ben", "block", "Ann") == NOBODY | {"blocked": ["Ann"]}
    assert act.waiting("Ben") == 0
    assert act("Ann") == unanswered
    assert act("Ann", "request", "Ben") == unanswered
    assert act("Ann", "remove", "Ben") == NOBODY
    assert act("Ann", "request", "Ben") == unanswered
    assert act("Ben") == NOBODY | {"blocked": ["Ann"]}
    act("Ben", "accept", "Ann", 404)
    assert act("Ann") == unanswered  # the refused accept left nothing behind
    assert "Unblock" in act("Ben", "request", "Ann", 409)
    assert act("Ben", "unblock", "Ann") == NOBODY | {"received": ["Ann"]}


def test_blocking_ends_a_friendship_and_ones_own_request(act):
    act("Ann", "request", "Ben")
    act("Ben", "accept", "Ann")
    assert act("Ann", "block", "Ben") == NOBODY | {"blocked": ["Ben"]}
    assert act("Ben") == NOBODY
    act("Ann", "request", "Cat")
    act("Ann", "block", "Cat")
    assert act("Cat") == NOBODY
    assert act("Ann", "unblock", "Ben") == NOBODY | {"blocked": ["Cat"]}  # not friends again


def test_who_cannot_be_asked(act, client, supa):  # noqa: F811
    assert "No player" in act("Ann", "request", "Nobody_Here", 404)
    assert act("Ann", "request", "ann", 409) == "That is your own username."
    headers = {"Authorization": f"Bearer {supa.token(sub=USER_ID)}"}  # has no username yet
    resp = client.post("/api/friends/request", json={"username": "Ann"}, headers=headers)
    assert (resp.status_code, resp.json()["detail"]) == (409, "Choose a username first.")
    bad = client.post("/api/friends/request", json={"username": "a@b.example"}, headers=headers)
    assert bad.status_code == 422 and "a@b.example" not in bad.text
    extra = {"username": "Ann", "user_id": IDS["Ben"]}
    assert client.post("/api/friends/request", json=extra, headers=headers).status_code == 422


def test_unanswered_requests_are_limited(act, monkeypatch):
    monkeypatch.setattr(friends, "MAX_WAITING", 1)
    act("Cat", "request", "Ann")
    act("Ann", "request", "Ben")
    act("Ann", "request", "Ben")  # the same one again is not another
    assert act("Ann", "request", "Cat") == NOBODY | {"friends": ["Cat"], "sent": ["Ben"]}
    act("Cat", "request", "Ben")
    act("Ann", "remove", "Cat")
    assert "unanswered" in act("Ann", "request", "Cat", 409)


def test_everything_at_once_leaves_one_state(act, conn):
    """Both ask at the same moment, over and over: always friends, never two requests."""
    with ThreadPoolExecutor(2) as pool:
        for _ in range(10):
            list(pool.map(lambda p: act(p[0], "request", p[1]), [("Ann", "Ben"), ("Ben", "Ann")]))
            assert act("Ann") == NOBODY | {"friends": ["Ben"]}
            act("Ann", "remove", "Ben")


def test_every_route_needs_sign_in(client):  # noqa: F811
    assert client.get("/api/friends").status_code == 401
    for what in ("request", "accept", "remove", "block", "unblock"):
        resp = client.post(f"/api/friends/{what}", json={"username": "Ann"})
        assert resp.status_code == 401


def test_a_deleted_account_leaves_everyones_lists(act, conn):
    act("Ann", "request", "Ben")
    act("Ben", "accept", "Ann")
    act("Cat", "block", "Ann")
    conn.execute("SELECT app_private.delete_account(%s)", (IDS["Ann"],))
    assert act("Ben") == act("Cat") == NOBODY
