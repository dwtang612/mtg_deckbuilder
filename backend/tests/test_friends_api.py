"""Friends: who may ask, answer, remove and block, and what the other player gets to know."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import pytest

from app.api import friends
from app.ingest.repository import refresh_browse, sync_printings, upsert_cards
from app.ingest.scryfall_mapping import map_card, map_printing
from app.services import inventory as inv
from tests.fake_supabase import USER_ID
from tests.scryfall_samples import DELVER, SOL_RING, printing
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
        del body["collection_private"]
        return {key: [p["username"] for p in people] for key, people in body.items()}

    run.waiting = lambda who: client.get("/api/me", headers=headers[who]).json()["friend_requests"]
    return run


def test_a_request_is_sent_and_accepted(act):
    assert act("Ann") == NOBODY
    assert act("Ann", "request", "bEN") == NOBODY | {"sent": ["Ben"]}
    assert act("Ann", "request", "Ben") == NOBODY | {"sent": ["Ben"]}  # asking twice
    assert act.waiting("Ann") == 0
    assert act.waiting("Ben") == 1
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
    assert resp.status_code == 409
    assert resp.json()["detail"] == "Choose a username first."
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
    assert client.post("/api/friends/privacy", json={"private": True}).status_code == 401


def test_a_deleted_account_leaves_everyones_lists(act, conn):
    act("Ann", "request", "Ben")
    act("Ben", "accept", "Ann")
    act("Cat", "block", "Ann")
    conn.execute("SELECT app_private.delete_account(%s)", (IDS["Ann"],))
    assert act("Ben") == act("Cat") == NOBODY


# --- a friend's collection -----------------------------------------------------------------

RING = printing(SOL_RING, "c21", "263", prices={"usd": "1.50", "usd_foil": "4.00"})
FLIP = printing(DELVER, "isd", "51", finishes=["nonfoil", "foil"], prices={"usd": "0.25"})


@pytest.fixture
def see(act, client, supa, conn):  # noqa: F811
    """see("Ben", "Ann") is Ann's collection as Ben. Ann and Ben are friends; Ann owns two cards."""
    upsert_cards(conn, [map_card(c) for c in (SOL_RING, DELVER)], {})
    sync_printings(conn, [map_printing(p) for p in (RING, FLIP)])
    refresh_browse(conn)
    headers = {
        name: {"Authorization": f"Bearer {supa.token(sub=uid, email=f'{name}@example.com')}"}
        for name, uid in IDS.items()
    }
    for body in (
        {"scryfall_id": RING["id"], "quantity": 2, "paid_each": "77.31"},
        {"scryfall_id": FLIP["id"], "condition": "LP"},
    ):
        added = client.post("/api/inventory/add", json=body, headers=headers["Ann"])
        assert added.status_code == 200
    act("Ann", "request", "Ben")
    act("Ben", "accept", "Ann")

    def run(who: str, whom: str, **params):
        url, person = "/api/friends/collection", {"username": whom}
        seen = client.get(url, params=person | params, headers=headers[who])
        # The names offered while typing are open and closed exactly as the collection is.
        names = client.get(f"{url}/names", params=person | {"q": "ol"}, headers=headers[who])
        if seen.status_code in (403, 404):
            assert names.status_code == seen.status_code
            assert names.json() == seen.json()
        elif whom.lower() == "ann" and not params:
            assert names.json() == {"names": ["Sol Ring"]}
        return seen

    return run


def test_a_friend_sees_cards_and_prices_and_nothing_else(see):
    resp = see("Ben", "aNN")
    body = resp.json()
    assert resp.status_code == 200
    assert body["username"] == "Ann"
    assert [(i["name"], i["quantity"], i["price_usd"], i["value_usd"]) for i in body["items"]] == [
        ("Delver of Secrets // Insectile Aberration", 1, 0.25, 0.25),
        ("Sol Ring", 2, 1.5, 3.0),
    ]
    assert body["found"] == {"entries": 2, "copies": 3, "value_usd": 3.25}
    assert body["totals"] == {
        "entries": 2, "copies": 3, "cards": 2, "value_usd": 3.25, "unpriced_entries": 0,
    }  # fmt: skip
    # Written out rather than taken from the code: a new field must be shared on purpose.
    assert set(body["items"][0]) == {
        "scryfall_id", "oracle_id", "name", "code", "set_name", "finish", "condition", "language",
        "quantity", "price_usd", "value_usd", "image", "image_normal",
    }  # fmt: skip
    for private in ("paid", "gain", "77.31", "154.62", "@example.com", *IDS.values()):
        assert private not in resp.text


def test_a_friends_collection_is_searched_filtered_and_sorted(see):
    def names(**params):
        return [i["name"][:6] for i in see("Ben", "Ann", **params).json()["items"]]

    assert names(q="sol") == names(q="C21") == names(max_cmc=1, type="artifact") == ["Sol Ri"]
    assert names(condition="LP") == names(sort="price_asc", limit=1) == ["Delver"]
    assert names(sort="value_desc") == ["Sol Ri", "Delver"]
    assert names(limit=1, offset=1) == ["Sol Ri"]
    found = see("Ben", "Ann", q="sol").json()
    assert found["found"]["copies"] == 2
    assert found["totals"]["copies"] == 3


def test_a_friends_cards_that_i_do_not_own(see, client, supa):  # noqa: F811
    def names(who, **params):
        return [i["name"][:6] for i in see(who, "Ann", missing=True, **params).json()["items"]]

    assert names("Ben") == ["Delver", "Sol Ri"]
    headers = {"Authorization": f"Bearer {supa.token(sub=IDS['Ben'], email='Ben@example.com')}"}
    owned = {"scryfall_id": FLIP["id"], "finish": "foil"}
    assert client.post("/api/inventory/add", json=owned, headers=headers).status_code == 200
    assert names("Ben") == ["Sol Ri"]  # another copy of the same card counts as owning it
    assert names("Ben", q="delver") == []
    assert see("Cat", "Ann", missing=True).status_code == 404


def test_a_friends_cards_of_one_set(see, client, supa, conn):  # noqa: F811
    insert = "INSERT INTO sets (code, name, set_type, digital) VALUES (%s, %s, 'core', false)"
    codes = {i["code"].split()[0]: i["set_name"] for i in see("Ben", "Ann").json()["items"]}
    assert len(codes) == 2
    for code, name in [*codes.items(), ("ZZZ", "Never Owned Commander")]:
        conn.execute(insert, (code.lower(), name))
    conn.commit()
    for code, name in codes.items():
        for typed in (code, name):
            found = see("Ben", "Ann", set=typed).json()["items"]
            assert {i["code"].split()[0] for i in found} == {code}

    def offered(who, q):
        headers = {
            "Authorization": f"Bearer {supa.token(sub=IDS[who], email=f'{who}@example.com')}"
        }
        params = {"username": "Ann", "q": q, "of": "sets"}
        return client.get("/api/friends/collection/names", params=params, headers=headers)

    for code, name in codes.items():
        assert offered("Ben", code).json() == {"names": [name]}
    assert offered("Ben", "zzz").json() == {"names": []}
    assert offered("Cat", "is").status_code == 404
    assert see("Cat", "Ann", set="isd").status_code == 404


def test_what_a_friend_paid_cannot_be_sorted_out(see):
    """The order would tell who paid more for what."""
    assert len(inv.SHARED_SORTS) == 14
    for sort in ("paid_asc", "paid_desc", "gain_asc", "gain_desc"):
        assert see("Ben", "Ann", sort=sort).status_code == 422


def test_only_friends_of_this_moment_see_a_collection(see, act):
    refused = "You are not friends with this player."

    def closed(who, whom):
        resp = see(who, whom)
        return (resp.status_code, resp.json()) == (404, {"detail": refused})

    assert see("Ben", "Ann").status_code == see("Ann", "Ben").status_code == 200
    assert closed("Cat", "Ann") and closed("Ben", "Cat")  # strangers
    assert closed("Ben", "Nobody_Here") and closed("Ann", "Ann")
    act("Cat", "request", "Ann")
    assert closed("Cat", "Ann") and closed("Ann", "Cat")  # asked, not answered
    act("Ann", "remove", "Ben")
    assert closed("Ben", "Ann") and closed("Ann", "Ben")  # no longer friends
    act("Ben", "request", "Ann")
    act("Ann", "accept", "Ben")
    act("Ann", "block", "Ben")
    assert closed("Ben", "Ann") and closed("Ann", "Ben")
    act("Ann", "unblock", "Ben")
    assert closed("Ben", "Ann")  # unblocked is not friends again


def test_a_block_closes_a_collection_even_beside_a_friendship(see, conn):
    """Blocking ends the friendship, so this state should not exist. If it does, closed."""
    for pair in (("Ann", "Ben"), ("Ben", "Ann")):
        conn.execute("DELETE FROM blocks")
        conn.execute("INSERT INTO blocks VALUES (%s, %s)", [IDS[name] for name in pair])
        assert see("Ben", "Ann").status_code == see("Ann", "Ben").status_code == 404


def test_a_friends_collection_needs_sign_in_and_a_username(see, client):  # noqa: F811
    assert client.get("/api/friends/collection?username=Ann").status_code == 401
    assert client.get("/api/friends/collection/names?username=Ann&q=ol").status_code == 401
    bad = see("Ben", "a@b.example")
    assert bad.status_code == 422 and "a@b.example" not in bad.text


@pytest.fixture
def hide(client, supa):  # noqa: F811
    """hide("Ann") makes Ann's collection private; hide("Ann", False) opens it again."""

    def run(who: str, private: object = True, expect: int = 200, **extra):
        headers = {"Authorization": f"Bearer {supa.token(sub=IDS.get(who, USER_ID))}"}
        resp = client.post(
            "/api/friends/privacy", json={"private": private, **extra}, headers=headers
        )
        assert resp.status_code == expect, resp.text
        return resp.json()

    return run


def test_a_private_collection_is_closed_to_friends_until_it_is_opened(see, hide):
    assert hide("Ann")["collection_private"] is True
    resp = see("Ben", "aNN")
    assert resp.status_code == 403
    assert resp.json() == {"detail": "Ann keeps their collection private."}
    assert see("Ann", "Ben").status_code == 200  # hers alone is closed
    assert hide("Ann")["collection_private"] is True  # the same again changes nothing
    assert hide("Ann", False)["collection_private"] is False
    assert see("Ben", "Ann").json()["totals"]["copies"] == 3


def test_only_friends_learn_that_a_collection_is_private(see, act, hide, client, supa):  # noqa: F811
    def lists(who):
        headers = {"Authorization": f"Bearer {supa.token(sub=IDS[who])}"}
        return client.get("/api/friends", headers=headers).json()

    hide("Ann")
    assert [(p["username"], p["private"]) for p in lists("Ben")["friends"]] == [("Ann", True)]
    assert lists("Ben")["collection_private"] is False
    assert [(p["username"], p["private"]) for p in lists("Ann")["friends"]] == [("Ben", False)]
    refused = {"detail": "You are not friends with this player."}
    act("Cat", "request", "Ann")
    assert see("Cat", "Ann").json() == refused
    assert set(lists("Cat")["sent"][0]) == {"username", "since"}
    act("Ann", "block", "Ben")
    act("Ben", "block", "Ann")
    assert see("Ben", "Ann").json() == refused
    assert set(lists("Ben")["blocked"][0]) == {"username", "since"}


def test_privacy_is_set_for_oneself_only_and_never_by_accident(see, hide):
    hide("Ann", True, 422, username="Ben")
    hide("Ann", True, 422, user_id=IDS["Ben"])
    for unclear in (None, "no", 1):
        hide("Ann", unclear, 422)
    assert see("Ben", "Ann").status_code == see("Ann", "Ben").status_code == 200
    assert hide("Somebody without a username", True, 409)["detail"] == "Choose a username first."
