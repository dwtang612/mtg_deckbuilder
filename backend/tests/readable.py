"""Words for what tests compare, so that an assertion, and what pytest prints when it fails, can be
read without knowing what a bare 0, 1 or row[0] stands for."""

from __future__ import annotations

from enum import IntEnum
from typing import Any, NamedTuple

import psycopg


class Script(IntEnum):
    """How a script ended: its exit code."""

    SUCCEEDED = 0
    FAILED = 1
    REFUSED = 2  # wrong settings or login: it stopped before doing anything


class Paid(NamedTuple):
    """What the copies of one entry of a collection cost, as the site shows it."""

    copies: int
    with_own_price: int  # the others count as from a pack
    total: float
    each: float
    gain: float | None  # None: no price today


class Held(NamedTuple):
    """An entry of a collection, as the database keeps it."""

    copies: int
    with_own_price: int
    cost: float


class Run(NamedTuple):
    """What a sync wrote down about itself."""

    status: str
    cards_seen: int
    cards_inserted: int
    cards_removed: int
    error: str | None


def count(conn: psycopg.Connection, table: str) -> int:
    """How many rows of this table the current login can see."""
    return value(conn, f"SELECT count(*) FROM {table}")


def value(conn: psycopg.Connection, sql: str, params: Any = None) -> Any:
    """The single value a query gives."""
    row = conn.execute(sql, params).fetchone()
    assert row is not None and len(row) == 1, f"not a single value: {sql}"
    return row[0]
