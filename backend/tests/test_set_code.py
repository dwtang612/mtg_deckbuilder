"""Reading a search box entry as a set code."""

from __future__ import annotations

import pytest

from app.core.set_code import read_set_code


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
