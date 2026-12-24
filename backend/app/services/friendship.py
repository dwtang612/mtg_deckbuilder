"""Who is friends with whom: the one check behind everything a player shows to another."""

from __future__ import annotations

from typing import Any
from uuid import UUID

import psycopg

from app.services.inventory import InventoryError


def friends_now(a: str, b: str) -> str:
    """SQL: the players in these two columns or parameters are friends at this moment, and neither
    blocked the other. The names are ours, never input."""
    pair = f"(({a}, {b}), ({b}, {a}))"
    return (
        f"(EXISTS (SELECT 1 FROM friendships f WHERE (f.requester, f.addressee) IN {pair}"
        f" AND f.accepted_at IS NOT NULL)"
        f" AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker, b.blocked) IN {pair}))"
    )


def find_friend(conn: psycopg.Connection, me: UUID, username: str) -> dict[str, Any]:
    """The friend's user_id, username and collection_private. 404 for anyone who is not a friend
    now, in the same words whether they never were, ended it, blocked you, or do not exist."""
    friend = conn.execute(
        "SELECT p.user_id, p.username, p.collection_private FROM players p"
        f" WHERE lower(p.username) = lower(%(username)s) AND {friends_now('%(me)s', 'p.user_id')}",
        {"me": me, "username": username},
    ).fetchone()
    if friend is None:
        raise InventoryError(404, "You are not friends with this player.")
    return friend


def lock_pair(conn: psycopg.Connection, a: UUID, b: UUID) -> None:
    """Hold two players until the change between them is saved, so that two clicks at once (an
    acceptance and a block, say) happen one after the other."""
    pair = " ".join(sorted((str(a), str(b))))
    conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (pair,))
