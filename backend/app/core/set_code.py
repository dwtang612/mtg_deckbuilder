"""Reads a search box entry as a set code: "MUL", or "MUL 33" with a collector number."""

from __future__ import annotations

import re

_CODE = re.compile(r"[a-z0-9]{2,8}", re.ASCII)
# "mul33". Only for codes of letters alone: "c2126" could be C21 26 as well as C 2126.
_TOGETHER = re.compile(r"([a-z]{3,5})(#?[0-9]{1,4}[a-z]?)", re.ASCII)

Reading = tuple[str, list[str] | None]


def read_set_code(text: str) -> Reading | None:
    """The set code in lower case, and how its collector number may be written (None if the
    text has none). None when the text cannot be a set code. Whether the set exists is for
    the database to say: "war" is a set, "sol" is not."""
    words = text.lower().split()
    if len(words) not in (1, 2) or not _CODE.fullmatch(words[0]):
        return None
    if len(words) == 1:
        return words[0], None
    number = words[1].removeprefix("#")
    # Cards print "0033" where Scryfall says "33".
    return words[0], sorted({number, number.lstrip("0") or number})


def readings(text: str) -> list[Reading]:
    """Every way to read the text, the likeliest first: "mul33" is the set MUL33 if there is
    one, else card 33 of MUL."""
    split = _TOGETHER.fullmatch(text.strip().lower())
    ways = [read_set_code(text), read_set_code(" ".join(split.groups())) if split else None]
    return [way for way in ways if way is not None]
