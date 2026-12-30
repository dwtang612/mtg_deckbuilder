"""The collection CSV translator: columns, values, problems, limits. No database.

Every row here is made up; no real export is ever committed.
"""

from __future__ import annotations

import csv
import io
from decimal import Decimal
from uuid import UUID

import pytest

from app.core import collection_csv as cc

MANABOX_HEADER = (
    "Name,Set code,Set name,Collector number,Foil,Rarity,Quantity,ManaBox ID,Scryfall ID,"
    "Purchase price,Misprint,Altered,Signed,Condition,Language,Proxy,Purchase price currency,"
    "Added"
)
ID = "a58c364e-d0c5-41b9-8c8b-2e5a99468cc7"


def manabox(*rows: str) -> str:
    return "\n".join([MANABOX_HEADER, *rows])


def test_a_manabox_export_maps_every_field():
    parsed = cc.parse_collection_csv(
        manabox(
            f"Sol Ring,C21,Commander 2021,263,normal,uncommon,2,1,{ID},1.10,false,false,false,"
            "near_mint,en,false,USD,2026-07-05T17:55:27.663Z",
            '"Nashi, Searcher in the Dark",DSK,Duskmourn,223,foil,rare,1,2,,0.28,false,false,'
            "false,lightly_played,ja,false,USD,2026-12-20T05:50:25.026Z",
        )
    )
    assert parsed.problems == []
    assert parsed.data_rows == 2
    first, second = parsed.rows
    assert first == cc.ImportRow(
        2, "Sol Ring", UUID(ID), "c21", "263", "nonfoil", "NM", "en", 2, Decimal("1.10")
    )
    assert second.name == "Nashi, Searcher in the Dark"
    assert second.scryfall_id is None
    assert second.finish == "foil"
    assert second.condition == "LP"
    assert second.language == "ja"


@pytest.mark.parametrize(
    "header",
    [
        "Name,Set,Collector Number,Count",  # Moxfield-like
        "card_name;set_code;collector_number;qty",  # semicolons, underscores
        "CARD NAME\tSET CODE\tCOLLECTOR #\tAMOUNT",  # tabs, capitals
        "\ufeffName,Edition Code,Card Number,Quantity",  # a byte order mark
    ],
)
def test_headers_are_found_whatever_the_spelling(header):
    sep = ";" if ";" in header else "\t" if "\t" in header else ","
    parsed = cc.parse_collection_csv(header + "\n" + sep.join(["Sol Ring", "C21", "263", "3"]))
    assert parsed.problems == []
    row = parsed.rows[0]
    assert row.name == "Sol Ring"
    assert row.set_code == "c21"
    assert row.number == "263"
    assert row.quantity == 3


def test_a_file_without_a_card_column_is_refused():
    with pytest.raises(cc.ImportFileError, match="No column names a card"):
        cc.parse_collection_csv("Set code,Quantity\nC21,1")
    with pytest.raises(cc.ImportFileError, match="empty"):
        cc.parse_collection_csv("")


def test_set_code_alone_is_not_enough_but_name_alone_is():
    with pytest.raises(cc.ImportFileError):
        cc.parse_collection_csv("Set code,Foil\nC21,foil")
    assert cc.parse_collection_csv("Name\nSol Ring").rows[0].quantity == 1  # no column: 1


@pytest.mark.parametrize(
    "value,finish",
    [("", "nonfoil"), ("normal", "nonfoil"), ("Foil", "foil"), ("true", "foil"),
     ("etched", "etched"), ("Etched Foil", "etched")],
)  # fmt: skip
def test_finish_words(value, finish):
    assert cc.parse_collection_csv(f"Name,Foil\nSol Ring,{value}").rows[0].finish == finish


@pytest.mark.parametrize(
    "value,condition",
    [("", "NM"), ("near_mint", "NM"), ("Mint", "NM"), ("lightly_played", "LP"),
     ("Excellent", "LP"), ("moderately_played", "MP"), ("Played", "MP"),
     ("heavily_played", "HP"), ("damaged", "DMG"), ("Poor", "DMG")],
)  # fmt: skip
def test_condition_words(value, condition):
    rows = cc.parse_collection_csv(f"Name,Condition\nSol Ring,{value}").rows
    assert rows[0].condition == condition


@pytest.mark.parametrize(
    "value,language",
    [("", "en"), ("en", "en"), ("Japanese", "ja"), ("zh_CN", "zhs"), ("ZHT", "zht"),
     ("Phyrexian", "ph")],
)  # fmt: skip
def test_language_words(value, language):
    rows = cc.parse_collection_csv(f"Name,Language\nSol Ring,{value}").rows
    assert rows[0].language == language


@pytest.mark.parametrize(
    "line,code",
    [
        ("Sol Ring,0,normal,NM,en,false", "bad_quantity"),
        ("Sol Ring,-2,normal,NM,en,false", "bad_quantity"),
        ("Sol Ring,two,normal,NM,en,false", "bad_quantity"),
        ("Sol Ring,100001,normal,NM,en,false", "bad_quantity"),
        ("Sol Ring,1,gold,NM,en,false", "bad_finish"),
        ("Sol Ring,1,normal,pristine,en,false", "bad_condition"),
        ("Sol Ring,1,normal,NM,xx,false", "bad_language"),
        ("Sol Ring,1,normal,NM,en,true", "proxy"),
        (",1,normal,NM,en,false", "no_card"),
        ("X" * 201 + ",1,normal,NM,en,false", "name_too_long"),
    ],
)
def test_each_unusable_row_is_reported_with_its_line_and_reason(line, code):
    text = "Name,Quantity,Foil,Condition,Language,Proxy\nSol Ring,1,,,,\n" + line
    parsed = cc.parse_collection_csv(text)
    assert len(parsed.rows) == 1
    [problem] = parsed.problems
    assert problem.line == 3
    assert problem.code == code
    assert problem.message == cc.MESSAGES[code]
    assert problem.name is None or len(problem.name) <= cc.MAX_NAME_LENGTH


def test_a_broken_scryfall_id_falls_back_to_the_other_identifiers():
    parsed = cc.parse_collection_csv("Scryfall ID,Set code,Collector number\nnot-an-id,C21,263")
    row = parsed.rows[0]
    assert row.scryfall_id is None
    assert row.set_code == "c21"
    assert row.number == "263"
    only_id = cc.parse_collection_csv("Scryfall ID,Name\nnot-an-id,")
    assert only_id.problems[0].code == "no_card"


def test_blank_lines_are_ignored_and_line_numbers_follow_the_file():
    text = 'Name,Quantity\n\n"Fire // Ice\nwith a line break",1\n,\nnot a number row,x'
    parsed = cc.parse_collection_csv(text)
    assert parsed.data_rows == 2
    assert parsed.rows[0].line == 4  # the quoted field spans lines 3 and 4
    assert parsed.problems[0].line == 6


def test_too_many_rows_refuses_the_file(monkeypatch):
    monkeypatch.setattr(cc, "MAX_IMPORT_ROWS", 3)
    cc.parse_collection_csv("Name\n" + "Sol Ring\n" * 3)
    with pytest.raises(cc.ImportFileError, match="more than 3 rows"):
        cc.parse_collection_csv("Name\n" + "Sol Ring\n" * 4)


def test_only_utf8_is_accepted():
    assert cc.decode("\ufeffName\nLim-Dûl".encode()) == "Name\nLim-Dûl"
    with pytest.raises(cc.ImportFileError, match="UTF-8"):
        cc.decode("Name\nLim-Dûl".encode("latin-1"))


def exported(**overrides) -> dict:
    row = {
        "name": "Sol Ring", "set_code": "c21", "set_name": "Commander 2021",
        "collector_number": "263", "finish": "nonfoil", "quantity": 2, "condition": "NM",
        "language": "en", "scryfall_id": ID, "paid_copies": 0, "paid_usd": Decimal(0),
    }  # fmt: skip
    return row | overrides


@pytest.mark.parametrize("finish", ["nonfoil", "foil", "etched"])
@pytest.mark.parametrize("condition", ["NM", "LP", "MP", "HP", "DMG"])
def test_export_then_import_keeps_every_finish_and_condition(finish, condition):
    text = cc.write_collection_csv([exported(finish=finish, condition=condition)])
    parsed = cc.parse_collection_csv(text)
    assert parsed.problems == []
    row = cc.ImportRow(2, "Sol Ring", UUID(ID), "c21", "263", finish, condition, "en", 2)
    assert parsed.rows == [row]


def test_export_then_import_keeps_every_language():
    text = cc.write_collection_csv([exported(language=code) for code in cc.LANGUAGE_CODES])
    assert [r.language for r in cc.parse_collection_csv(text).rows] == list(cc.LANGUAGE_CODES)


@pytest.mark.parametrize(
    "name",
    ["+2 Mace", "=1+1", "-1", "@cmd", 'Kongming, "Sleeping Dragon"', "Lim-D\u00fbl's Vault",
     "'Quoted", "Fire // Ice"],
)  # fmt: skip
def test_no_exported_cell_can_run_as_a_formula_and_names_survive(name):
    text = cc.write_collection_csv([exported(name=name, set_name="=HYPERLINK(1)")])
    cells = list(csv.reader(io.StringIO(text, newline="")))[1]
    assert not any(c.startswith(cc.FORMULA_STARTS) for c in cells)
    assert cc.parse_collection_csv(text).rows[0].name == name


# --- purchase prices -----------------------------------------------------------------------


@pytest.mark.parametrize(
    "price,currency,expected",
    [
        ("1.29", "USD", (Decimal("1.29"), None)),
        ("$1,234.50", "", (Decimal("1234.50"), None)),
        (".5", "usd", (Decimal("0.5"), None)),
        ("0", "USD", (Decimal(0), None)),  # free is a price
        ("", "USD", (None, None)),  # blank is not
        ("", "EUR", (None, None)),
        ("1.29", "EUR", (None, "other_currency")),
        ("-1", "USD", (None, "bad_price")),
        ("1,29", "USD", (None, "bad_price")),  # a decimal comma: never guessed
        ("NaN", "USD", (None, "bad_price")),
        ("1e3", "USD", (None, "bad_price")),
        ("1000001", "USD", (None, "bad_price")),
        ("9" * 5000, "USD", (None, "bad_price")),
    ],
)
def test_purchase_prices(price, currency, expected):
    text = f'Name,Purchase price,Purchase price currency\nSol Ring,"{price}",{currency}\n'
    parsed = cc.parse_collection_csv(text)
    assert parsed.has_prices and parsed.problems == []  # a bad price never loses the card
    assert (parsed.rows[0].price, parsed.rows[0].price_problem) == expected


@pytest.mark.parametrize(
    "quantity,paid_copies,paid_usd",
    [(2, 2, "2.08"), (3, 3, "10.00"), (7, 7, "0.01"), (5, 2, "3.33"), (4, 4, "0.00"),
     (99_991, 99_991, "123456.78"), (100_000, 99_999, "0.03")],
)  # fmt: skip
def test_an_export_carries_the_exact_total_paid(quantity, paid_copies, paid_usd):
    entry = exported(quantity=quantity, paid_copies=paid_copies, paid_usd=Decimal(paid_usd))
    rows = cc.parse_collection_csv(cc.write_collection_csv([entry])).rows
    priced = [r for r in rows if r.price is not None]
    assert sum(r.quantity for r in rows) == quantity
    assert sum(r.quantity for r in priced) == paid_copies
    assert sum(cc.total_paid(r.price, r.quantity) for r in priced) == Decimal(paid_usd)
