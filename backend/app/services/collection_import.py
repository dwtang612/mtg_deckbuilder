"""Import a collection CSV (Phase 4c-3): resolve rows to printings, preview, then commit.

Resolution uses the strongest identifier a row has, falling back in order:
1. Scryfall ID: exact.
2. Set code and collector number: the natural key, also right when Scryfall reissued an ID.
3. Card name (plus set code, if the row has one): only when that leaves exactly one card
   and one printing. Otherwise the row is reported, never guessed: a name alone does not
   say which printing, and the printing sets the value.

Two modes. `replace` (the default) makes the collection exactly what the file says, so
importing the same export twice changes nothing. `add` adds the file's copies to what is
there. Either way the import is one transaction: all of it or none of it. A dry run does
every step, counts the changes, and rolls back.

Purchase prices: other apps fill them in with the market price of the day, so by default only
a file exported from this site is believed (`prices="auto"`); any other card counts as from a
pack. With "file", the file's price column decides, blanks included. Where prices are not read,
`replace` keeps those of the entries it keeps.

`user_id` comes only from the verified sign-in token, as everywhere in the collection.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

import psycopg

from app.core.collection_csv import (
    PRICE_MESSAGES,
    ImportRow,
    ParsedImport,
    RowProblem,
    total_paid,
)
from app.core.validator import CardInfo, group_candidates, name_key
from app.services.deck_validation import lookup_cards
from app.services.inventory import (
    MAX_QUANTITY,
    MAX_ROWS_PER_USER,
    CopyKey,
    InventoryError,
    kept_paid,
)

Mode = Literal["replace", "add"]
Prices = Literal["auto", "pack", "file"]
MAX_REPORTED_PROBLEMS = 1000  # every problem is counted; the first 1000 are listed

MESSAGES = {
    "unknown_printing": (
        "No card we track matches this row. Tokens, art cards and other non-game cards "
        "are not tracked."
    ),
    "ambiguous_name": "This name matches more than one card; add a set code and collector number.",
    "several_printings": (
        "This card has several printings; add a set code and collector number, or a Scryfall ID."
    ),
    "finish_not_made": "That printing was never made in this finish.",
    "too_many_copies": f"Together these rows pass {MAX_QUANTITY} copies of one entry.",
}


@dataclass(frozen=True, slots=True)
class _Printing:
    scryfall_id: UUID
    oracle_id: str
    set_code: str
    number: str
    finishes: tuple[str, ...]


def _problem(row: ImportRow, code: str) -> RowProblem:
    return RowProblem(row.line, row.name, code, MESSAGES[code])


def _printings(conn: psycopg.Connection, where: str, params: dict[str, Any]) -> list[_Printing]:
    rows = conn.execute(
        "SELECT scryfall_id, oracle_id::text, set_code, collector_number, finishes"
        f" FROM printings WHERE {where}",
        params,
    ).fetchall()
    return [
        _Printing(
            r["scryfall_id"],
            r["oracle_id"],
            r["set_code"],
            r["collector_number"],
            tuple(r["finishes"]),
        )
        for r in rows
    ]


def resolve_rows(
    conn: psycopg.Connection, rows: list[ImportRow]
) -> tuple[list[tuple[ImportRow, _Printing]], list[RowProblem]]:
    """Each row's printing, or the reason it has none. Three queries at most, whatever the
    file's size, plus the card-name lookup when some rows carry only a name."""
    ids = sorted({r.scryfall_id for r in rows if r.scryfall_id is not None}, key=str)
    by_id: dict[UUID, _Printing] = {}
    if ids:
        for p in _printings(conn, "scryfall_id = ANY(%(ids)s)", {"ids": ids}):
            by_id[p.scryfall_id] = p

    pending = [r for r in rows if r.scryfall_id not in by_id]
    codes = sorted({(r.set_code, r.number) for r in pending if r.set_code and r.number})
    by_code: dict[tuple[str, str], _Printing] = {}
    if codes:
        found = _printings(
            conn,
            "(set_code, collector_number) IN"
            " (SELECT * FROM unnest(%(sets)s::text[], %(numbers)s::text[]))",
            {"sets": [s for s, _ in codes], "numbers": [n for _, n in codes]},
        )
        by_code = {(p.set_code, p.number): p for p in found}

    by_name_rows = [r for r in pending if r.name and (r.set_code, r.number) not in by_code]
    names = sorted({r.name for r in by_name_rows if r.name})
    candidates: dict[str, list[CardInfo]] = {}
    printings_of: dict[str, list[_Printing]] = {}
    if names:
        candidates = group_candidates(lookup_cards(conn, names), names)
        oracle_ids = sorted({c.oracle_id for cards in candidates.values() for c in cards})
        if oracle_ids:
            for p in _printings(conn, "oracle_id = ANY(%(ids)s::uuid[])", {"ids": oracle_ids}):
                printings_of.setdefault(p.oracle_id, []).append(p)

    resolved: list[tuple[ImportRow, _Printing]] = []
    problems: list[RowProblem] = []
    for row in rows:
        printing = by_id.get(row.scryfall_id) if row.scryfall_id else None
        if printing is None and row.set_code and row.number:
            printing = by_code.get((row.set_code, row.number))
        if printing is None and row.name:
            printing_or_code = _by_name(row, candidates, printings_of)
            if isinstance(printing_or_code, str):
                problems.append(_problem(row, printing_or_code))
                continue
            printing = printing_or_code
        if printing is None:
            problems.append(_problem(row, "unknown_printing"))
        elif row.finish not in printing.finishes:
            problems.append(_problem(row, "finish_not_made"))
        else:
            resolved.append((row, printing))
    return resolved, problems


def _by_name(
    row: ImportRow,
    candidates: dict[str, list[CardInfo]],
    printings_of: dict[str, list[_Printing]],
) -> _Printing | str:
    key = name_key(row.name or "")
    found = candidates.get(key, [])
    full_name = [c for c in found if name_key(c.name) == key]  # as the deck validator does
    cards = {c.oracle_id for c in (full_name or found)}

    def in_set(oracle_id: str) -> list[_Printing]:
        return [
            p
            for p in printings_of.get(oracle_id, [])
            if row.set_code is None or p.set_code == row.set_code
        ]

    cards = {oid for oid in cards if in_set(oid)}
    if not cards:
        return "unknown_printing"
    if len(cards) > 1:
        return "ambiguous_name"
    choices = in_set(next(iter(cards)))
    return choices[0] if len(choices) == 1 else "several_printings"


def import_collection(
    conn: psycopg.Connection,
    user_id: UUID,
    parsed: ParsedImport,
    *,
    mode: Mode = "replace",
    prices: Prices = "auto",
    dry_run: bool = True,
) -> dict[str, Any]:
    """Resolve, count the changes, and (unless a dry run) write them, in one transaction."""
    resolved, problems = resolve_rows(conn, parsed.rows)
    read_prices = prices == "file" or (prices == "auto" and parsed.own_export)

    entries: dict[CopyKey, int] = {}
    paid: dict[CopyKey, tuple[int, Decimal]] = {}  # copies with a known price, their total
    first_line: dict[CopyKey, ImportRow] = {}
    for row, printing in resolved:
        key = CopyKey(printing.scryfall_id, row.finish, row.condition, row.language)  # type: ignore[arg-type]
        entries[key] = entries.get(key, 0) + row.quantity
        first_line.setdefault(key, row)
        copies, total = paid.get(key, (0, Decimal(0)))
        if read_prices and row.price is not None:
            copies, total = copies + row.quantity, total + total_paid(row.price, row.quantity)
        paid[key] = (copies, total)
    for key, quantity in list(entries.items()):
        if quantity > MAX_QUANTITY:
            problems.append(_problem(first_line[key], "too_many_copies"))
            del entries[key]

    problems = parsed.problems + problems
    problems.sort(key=lambda p: p.line)
    importing_rows = sum(1 for row, p in resolved if _key(row, p) in entries)
    unused_prices = [
        RowProblem(row.line, row.name, row.price_problem, PRICE_MESSAGES[row.price_problem])
        for row, p in resolved
        if read_prices and row.price_problem and _key(row, p) in entries
    ]

    with conn.transaction(force_rollback=dry_run):
        # One import at a time per player: a second one waits rather than interleaving.
        conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (str(user_id),))
        conn.execute(
            "CREATE TEMP TABLE import_items (scryfall_id uuid NOT NULL, finish text NOT NULL,"
            " condition text NOT NULL, language text NOT NULL, quantity int NOT NULL,"
            " paid_copies int NOT NULL, paid_usd numeric NOT NULL)"
            " ON COMMIT DROP"
        )
        with conn.cursor().copy(
            "COPY import_items (scryfall_id, finish, condition, language, quantity,"
            " paid_copies, paid_usd) FROM STDIN"
        ) as copy:
            for key, quantity in entries.items():
                copy.write_row(
                    (key.scryfall_id, key.finish, key.condition, key.language, quantity, *paid[key])
                )
        if mode == "replace" and not (read_prices and parsed.has_prices):
            paid_copies, paid_usd = kept_paid("x.quantity")
            conn.execute(
                f"UPDATE import_items x SET paid_copies = {paid_copies}, paid_usd = {paid_usd}"
                f" FROM inventory_items i WHERE i.user_id = %s AND {_MATCH}",
                (user_id,),
            )

        with_price = conn.execute(
            "SELECT coalesce(sum(paid_copies), 0) AS n FROM import_items"
        ).fetchone()["n"]
        changes = _changes(conn, user_id, mode)
        if changes["over_limit"]:
            raise InventoryError(
                422, f"{changes['over_limit']} entries would pass {MAX_QUANTITY} copies."
            )
        if changes["entries_after"] > MAX_ROWS_PER_USER:
            raise InventoryError(
                409, f"The collection would pass its limit of {MAX_ROWS_PER_USER} entries."
            )
        if not dry_run:
            _write(conn, user_id, mode)
        conn.execute("DROP TABLE import_items")

    return {
        "mode": mode,
        "dry_run": dry_run,
        "committed": not dry_run,
        "file": {"rows": parsed.data_rows},
        "importing": {
            "rows": importing_rows,
            "entries": len(entries),
            "copies": sum(entries.values()),
            "merged_rows": importing_rows - len(entries),
            "copies_with_price": with_price,
        },
        "prices": "file" if read_prices else "pack",
        "file_prices": sum(  # copies the file has a price for, used or not
            row.quantity for row, p in resolved if row.price is not None and _key(row, p) in entries
        ),
        "skipped": _report(problems),
        "unused_prices": _report(unused_prices),  # imported, but without the file's price
        "changes": {
            "added": changes["added"],
            "changed": changes["changed"],
            "unchanged": changes["unchanged"],
            "removed": changes["removed"],
        },
        "collection_after": {
            "entries": changes["entries_after"],
            "copies": changes["copies_after"],
        },
    }


def _report(problems: list[RowProblem]) -> dict[str, Any]:
    return {
        "rows": len(problems),
        "by_reason": dict(sorted(Counter(p.code for p in problems).items())),
        "items": [
            {"line": p.line, "name": p.name, "code": p.code, "message": p.message}
            for p in problems[:MAX_REPORTED_PROBLEMS]
        ],
        "truncated": len(problems) > MAX_REPORTED_PROBLEMS,
    }


def _key(row: ImportRow, printing: _Printing) -> CopyKey:
    return CopyKey(printing.scryfall_id, row.finish, row.condition, row.language)  # type: ignore[arg-type]


_MATCH = (
    "x.scryfall_id = i.scryfall_id AND x.finish = i.finish AND x.condition = i.condition"
    " AND x.language = i.language"
)


def _changes(conn: psycopg.Connection, user_id: UUID, mode: Mode) -> dict[str, int]:
    """What the import would do to this player's collection, counted in SQL."""
    return conn.execute(
        f"""
        WITH mine AS (SELECT * FROM inventory_items WHERE user_id = %(user_id)s),
        pairs AS (
            SELECT x.quantity AS new_q, i.quantity AS old_q,
                   (x.quantity, x.paid_copies, x.paid_usd)
                     = (i.quantity, i.paid_copies, i.paid_usd) AS same
            FROM import_items x LEFT JOIN mine i ON {_MATCH}
        )
        SELECT
          (SELECT count(*) FROM pairs WHERE old_q IS NULL) AS added,
          (SELECT count(*) FROM pairs WHERE old_q IS NOT NULL
             AND (%(mode)s = 'add' OR NOT same)) AS changed,
          (SELECT count(*) FROM pairs WHERE %(mode)s = 'replace' AND same) AS unchanged,
          (SELECT count(*) FROM pairs WHERE %(mode)s = 'add' AND old_q + new_q > %(cap)s)
             AS over_limit,
          CASE WHEN %(mode)s = 'replace' THEN
            (SELECT count(*) FROM mine i
             WHERE NOT EXISTS (SELECT 1 FROM import_items x WHERE {_MATCH}))
          ELSE 0 END AS removed,
          CASE WHEN %(mode)s = 'replace' THEN (SELECT count(*) FROM import_items)
          ELSE (SELECT count(*) FROM mine) + (SELECT count(*) FROM pairs WHERE old_q IS NULL)
          END AS entries_after,
          CASE WHEN %(mode)s = 'replace' THEN (SELECT coalesce(sum(quantity), 0) FROM import_items)
          ELSE (SELECT coalesce(sum(quantity), 0) FROM mine)
             + (SELECT coalesce(sum(quantity), 0) FROM import_items)
          END AS copies_after
        """,
        {"user_id": user_id, "mode": mode, "cap": MAX_QUANTITY},
    ).fetchone()


def _write(conn: psycopg.Connection, user_id: UUID, mode: Mode) -> None:
    if mode == "replace":
        conn.execute(
            "DELETE FROM inventory_items i WHERE i.user_id = %s"
            f" AND NOT EXISTS (SELECT 1 FROM import_items x WHERE {_MATCH})",
            (user_id,),
        )
        held = ""
        only_if = (  # unchanged rows untouched
            " WHERE (inventory_items.quantity, inventory_items.paid_copies,"
            " inventory_items.paid_usd)"
            " <> (EXCLUDED.quantity, EXCLUDED.paid_copies, EXCLUDED.paid_usd)"
        )
    else:
        held = "inventory_items.{} + "
        only_if = ""
    new_values = ", ".join(
        f"{c} = {held.format(c)}EXCLUDED.{c}" for c in ("quantity", "paid_copies", "paid_usd")
    )
    conn.execute(
        f"""
        INSERT INTO inventory_items
          (user_id, scryfall_id, finish, condition, language, quantity, paid_copies, paid_usd)
        SELECT %s, scryfall_id, finish, condition, language, quantity, paid_copies, paid_usd
        FROM import_items
        ON CONFLICT (user_id, scryfall_id, finish, condition, language) DO UPDATE
          SET {new_values}, updated_at = now(){only_if}
        """,
        (user_id,),
    )
