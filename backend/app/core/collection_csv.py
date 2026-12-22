"""Collection CSV text -> import rows, and back (`write_collection_csv`). Pure functions: no
database, no network.

Translates another app's export into our vocabulary (finish, condition, language) and
reports every row it cannot use, with its line number and a reason. Which printing a row
means is decided later, against the database (`services/collection_import.py`).

Columns are found by their header, case and spacing ignored, under the names the common
apps use. ManaBox exports carry Scryfall IDs, the strongest identifier; Moxfield, Deckbox,
Archidekt and hand-made sheets usually carry a set code and collector number, or only a
name. A file needs at least one of: a Scryfall ID column, set code plus collector number,
or a name column.
"""

from __future__ import annotations

import csv
import io
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any
from uuid import UUID

MAX_IMPORT_BYTES = 4_000_000  # about 23,000 ManaBox rows; the collection limit is 20,000
MAX_IMPORT_ROWS = 20_000
MAX_ROW_QUANTITY = 100_000  # same as inventory.MAX_QUANTITY and the schema's CHECK
MAX_NAME_LENGTH = 200

# Normalized header -> our field. Normalized: lowercase, runs of spaces, "_" and "-" made
# one space, "#" kept ("collector #").
COLUMNS: dict[str, str] = {
    "scryfall id": "scryfall_id",
    "scryfallid": "scryfall_id",
    "set code": "set_code",
    "set": "set_code",
    "edition code": "set_code",
    "collector number": "number",
    "collector #": "number",
    "card number": "number",
    "number": "number",
    "name": "name",
    "card name": "name",
    "card": "name",
    "quantity": "quantity",
    "qty": "quantity",
    "count": "quantity",
    "amount": "quantity",
    "foil": "finish",
    "finish": "finish",
    "printing": "finish",
    "condition": "condition",
    "language": "language",
    "lang": "language",
    "proxy": "proxy",
}

FINISHES = {
    "": "nonfoil",
    "normal": "nonfoil",
    "nonfoil": "nonfoil",
    "non foil": "nonfoil",
    "regular": "nonfoil",
    "false": "nonfoil",
    "no": "nonfoil",
    "foil": "foil",
    "true": "foil",
    "yes": "foil",
    "etched": "etched",
    "etched foil": "etched",
    "foil etched": "etched",
}

CONDITIONS = {
    "": "NM",
    "mint": "NM",
    "near mint": "NM",
    "nm": "NM",
    "m": "NM",
    "lightly played": "LP",
    "light played": "LP",
    "slightly played": "LP",
    "excellent": "LP",
    "lp": "LP",
    "sp": "LP",
    "ex": "LP",
    "moderately played": "MP",
    "played": "MP",
    "good": "MP",
    "mp": "MP",
    "heavily played": "HP",
    "hp": "HP",
    "damaged": "DMG",
    "poor": "DMG",
    "dmg": "DMG",
    "dm": "DMG",
}

LANGUAGE_CODES = (
    "en", "es", "fr", "de", "it", "pt", "ja", "ko", "ru", "zhs", "zht",
    "he", "la", "grc", "ar", "sa", "ph", "qya", "tlh",
)  # fmt: skip
LANGUAGES = {code: code for code in LANGUAGE_CODES} | {
    "": "en",
    "english": "en",
    "spanish": "es",
    "french": "fr",
    "german": "de",
    "italian": "it",
    "portuguese": "pt",
    "japanese": "ja",
    "jp": "ja",
    "korean": "ko",
    "kr": "ko",
    "russian": "ru",
    "chinese simplified": "zhs",
    "simplified chinese": "zhs",
    "zh cn": "zhs",
    "cs": "zhs",
    "chinese traditional": "zht",
    "traditional chinese": "zht",
    "zh tw": "zht",
    "ct": "zht",
    "hebrew": "he",
    "latin": "la",
    "ancient greek": "grc",
    "arabic": "ar",
    "sanskrit": "sa",
    "phyrexian": "ph",
    "quenya": "qya",
    "klingon": "tlh",
}

TRUE_WORDS = {"true", "yes", "y", "1", "x"}


class ImportFileError(Exception):
    """The whole file is unusable. The message is fixed text and never repeats the file."""


@dataclass(frozen=True, slots=True)
class ImportRow:
    line: int  # line in the file where the row ends; the header is line 1
    name: str | None
    scryfall_id: UUID | None
    set_code: str | None  # lowercase, as in `printings`
    number: str | None
    finish: str
    condition: str
    language: str
    quantity: int


@dataclass(frozen=True, slots=True)
class RowProblem:
    line: int
    name: str | None
    code: str
    message: str


@dataclass(slots=True)
class ParsedImport:
    rows: list[ImportRow]
    problems: list[RowProblem]
    data_rows: int  # rows in the file, blank lines not counted


MESSAGES = {
    "no_card": "No Scryfall ID, set code with collector number, or name in this row.",
    "bad_quantity": f"Quantity must be a whole number from 1 to {MAX_ROW_QUANTITY}.",
    "bad_finish": "Finish not recognised (expected normal, foil or etched).",
    "bad_condition": "Condition not recognised (expected NM, LP, MP, HP or DMG).",
    "bad_language": "Language not recognised.",
    "proxy": "Marked as a proxy; proxies are not tracked.",
    "name_too_long": f"Card name is longer than {MAX_NAME_LENGTH} characters.",
}


def normalize_header(text: str) -> str:
    return " ".join(re.split(r"[\s_\-]+", text.strip().lstrip("\ufeff").lower())).strip()


def _word(text: str) -> str:
    return " ".join(re.split(r"[\s_\-]+", text.strip().lower())).strip()


def decode(data: bytes) -> str:
    """UTF-8 text, a byte order mark allowed. Anything else is refused, never guessed."""
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ImportFileError("The file is not UTF-8 text. Export it as CSV (UTF-8).") from None


def _delimiter(first_line: str) -> str:
    counts = {d: first_line.count(d) for d in (",", ";", "\t")}
    best = max(counts, key=counts.__getitem__)
    return best if counts[best] else ","


def parse_collection_csv(text: str) -> ParsedImport:
    """Every usable row, and every unusable one with its reason. Raises ImportFileError
    when the file as a whole cannot be read (no header, no card column, too many rows)."""
    text = text.lstrip("\ufeff")
    first_line = text.split("\n", 1)[0]
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=_delimiter(first_line))
    try:
        header = next(reader)
    except StopIteration:
        raise ImportFileError("The file is empty.") from None
    except csv.Error:
        raise ImportFileError("The file could not be read as CSV.") from None

    index: dict[str, int] = {}
    for i, title in enumerate(header):
        field = COLUMNS.get(normalize_header(title))
        if field and field not in index:  # the first column of a kind wins
            index[field] = i
    has_code = "set_code" in index and "number" in index
    if not ("scryfall_id" in index or has_code or "name" in index):
        raise ImportFileError(
            "No column names a card. The file needs a Scryfall ID column, Set code and "
            "Collector number columns, or a Name column."
        )

    parsed = ParsedImport([], [], 0)
    try:
        for cells in reader:
            if not any(c.strip() for c in cells):
                continue
            parsed.data_rows += 1
            if parsed.data_rows > MAX_IMPORT_ROWS:
                raise ImportFileError(
                    f"The file has more than {MAX_IMPORT_ROWS} rows, the most one import takes."
                )
            row_or_problem = _row(reader.line_num, cells, index)
            if isinstance(row_or_problem, RowProblem):
                parsed.problems.append(row_or_problem)
            else:
                parsed.rows.append(row_or_problem)
    except csv.Error:
        raise ImportFileError(
            f"The file could not be read as CSV after line {reader.line_num}."
        ) from None
    return parsed


def _row(line: int, cells: list[str], index: dict[str, int]) -> ImportRow | RowProblem:
    def cell(field: str) -> str:
        i = index.get(field)
        return _unguard(cells[i].strip()) if i is not None and i < len(cells) else ""

    name = cell("name") or None

    def problem(code: str) -> RowProblem:
        return RowProblem(line, name[:MAX_NAME_LENGTH] if name else None, code, MESSAGES[code])

    if name and len(name) > MAX_NAME_LENGTH:
        return problem("name_too_long")
    if cell("proxy").lower() in TRUE_WORDS:
        return problem("proxy")

    scryfall_id = None
    if raw_id := cell("scryfall_id"):
        try:
            scryfall_id = UUID(raw_id)
        except ValueError:
            scryfall_id = None  # a broken ID: fall back to the other identifiers
    set_code = cell("set_code").lower() or None
    number = cell("number") or None
    if set_code and len(set_code) > 8:
        set_code = None
    if number and len(number) > 16:
        number = None
    if scryfall_id is None and not (set_code and number) and not name:
        return problem("no_card")

    raw_quantity = cell("quantity") if "quantity" in index else "1"
    try:
        quantity = int(raw_quantity)
    except ValueError:
        return problem("bad_quantity")
    if not 1 <= quantity <= MAX_ROW_QUANTITY:
        return problem("bad_quantity")

    finish = FINISHES.get(_word(cell("finish")))
    if finish is None:
        return problem("bad_finish")
    condition = CONDITIONS.get(_word(cell("condition")))
    if condition is None:
        return problem("bad_condition")
    language = LANGUAGES.get(_word(cell("language")))
    if language is None:
        return problem("bad_language")

    return ImportRow(
        line, name, scryfall_id, set_code, number, finish, condition, language, quantity
    )


# ------------------------------------------------------------------ export

# Headers and words the import above reads back, so an export is also a backup.
EXPORT_COLUMNS = (
    "Name", "Set code", "Set name", "Collector number", "Foil", "Quantity", "Condition",
    "Language", "Scryfall ID",
)  # fmt: skip
EXPORT_FINISHES = {"nonfoil": "normal", "foil": "foil", "etched": "etched"}
EXPORT_CONDITIONS = {
    "NM": "near_mint",
    "LP": "lightly_played",
    "MP": "moderately_played",
    "HP": "heavily_played",
    "DMG": "damaged",
}
# A spreadsheet runs a cell that starts with one of these as a formula. A leading apostrophe
# makes it text; the import takes it off again. "+2 Mace" is a real card.
FORMULA_STARTS = ("=", "+", "-", "@", "\t", "\r")


def _guard(value: str) -> str:
    return "'" + value if value.startswith(FORMULA_STARTS) else value


def _unguard(value: str) -> str:
    return value[1:] if value[:1] == "'" and value[1:].startswith(FORMULA_STARTS) else value


def write_collection_csv(rows: Iterable[Mapping[str, Any]]) -> str:
    """Collection entries (`services/inventory.export_rows`) as CSV text, header first."""
    out = io.StringIO(newline="")
    writer = csv.writer(out)
    writer.writerow(EXPORT_COLUMNS)
    for r in rows:
        cells = (
            r["name"],
            r["set_code"].upper(),
            r["set_name"],
            r["collector_number"],
            EXPORT_FINISHES[r["finish"]],
            r["quantity"],
            EXPORT_CONDITIONS[r["condition"]],
            r["language"],
            r["scryfall_id"],
        )
        writer.writerow([_guard(str(c)) for c in cells])
    return out.getvalue()
