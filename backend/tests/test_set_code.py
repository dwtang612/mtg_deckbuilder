"""Reading a search box entry as a set code."""

from __future__ import annotations

import pytest

from app.core.set_code import read_set_code, readings


@pytest.mark.parametrize(
    ("text", "read"),
    [
        ("MUL", ("mul", None)),
        (" mul ", ("mul", None)),
        ("MUL 33", ("mul", ["33"])),
        ("tla #0033", ("tla", ["0033", "33"])),
        ("sld 0", ("sld", ["0"])),
        ("ISD 51★", ("isd", ["51★"])),
        ("plst A25-1", ("plst", ["a25-1"])),
        ("sol ring", ("sol", ["ring"])),  # the database says there is no such set
        ("", None),
        ("  ", None),
        ("Jace, the Mind Sculptor", None),
        ("%", None),
        ("a", None),
        ("Lim-Dul", None),
    ],
)
def test_read_set_code(text, read):
    assert read_set_code(text) == read


@pytest.mark.parametrize(
    ("text", "ways"),
    [
        ("mul 33", [("mul", ["33"])]),
        ("MUL33", [("mul33", None), ("mul", ["33"])]),
        (" mul#033 ", [("mul", ["033", "33"])]),
        ("isd51a", [("isd51a", None), ("isd", ["51a"])]),
        ("c21", [("c21", None)]),
        ("c21263", [("c21263", None)]),  # C21 263 or C2 1263? Not guessed
        ("mul", [("mul", None)]),
        ("sol ring", [("sol", ["ring"])]),
        ("%", []),
    ],
)
def test_code_and_number_written_together(text, ways):
    assert readings(text) == ways
