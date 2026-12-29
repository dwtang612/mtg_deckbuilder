import pytest

from app.core.search_text import plain, words


@pytest.mark.parametrize(
    ("typed", "expected"),
    [
        ("legendary elf", ["legendary", "elf"]),
        ('"draw a card" opponent', ["draw a card", "opponent"]),
        ('opponent "draw a c', ["opponent", "draw a c"]),  # still being typed
        ("“draw a card”", ["draw a card"]),
        ("flying, vigilance", ["flying", "vigilance"]),
        ("{T}: add {C}", ["{T}:", "add", "{C}"]),
        ("draw draw", ["draw"]),
        ('  , "" " "', []),
        ("", []),
    ],
)
def test_words(typed, expected):
    assert words(typed) == expected


def test_plain_names():
    assert plain("Nazgûl") == "nazgul"
    assert plain("Jötun Grunt") == "jotun grunt"
    assert plain("Urza’s Saga") == "urza's saga"
