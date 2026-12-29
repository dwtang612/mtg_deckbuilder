"""Reads what a player types in a search box or filter. Pure functions, no database."""

from __future__ import annotations

import re
import unicodedata

# Phones type curly quotes by themselves; card names and rules text hold straight ones.
_STRAIGHT = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"', "„": '"'})
_PART = re.compile(r'"([^"]*)"?|([^\s"]+)')
_SIGNS = str.maketrans({"®": None, "꞉": ":"})  # in a few names, and on no keyboard


def straight(text: str) -> str:
    return text.translate(_STRAIGHT)


def words(text: str) -> list[str]:
    """What must be found, in any order: each word, and each "quoted phrase" as written. A comma
    after a word only separates it from the next. An unclosed quote runs to the end, so results
    make sense while it is being typed."""
    found = []
    for part in _PART.finditer(straight(text)):
        phrase, word = part.groups()
        term = phrase if word is None else word.strip(",")
        if term.strip():
            found.append(term)
    return list(dict.fromkeys(found))


def plain(name: str) -> str:
    """Lower case, without accents: "Nazgûl" is "nazgul"."""
    parts = unicodedata.normalize("NFKD", straight(name).translate(_SIGNS))
    return "".join(c for c in parts if not unicodedata.combining(c)).lower()
