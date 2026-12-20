"""Portable catalogue search using the same versioned Unicode data as TypeScript."""

import json
from bisect import bisect_right
from collections.abc import Sequence
from importlib.resources import files

from .domain import JS_WHITESPACE, Railway

_UNICODE = json.loads(
    files(__package__)
    .joinpath("data", "search-unicode.json")
    .read_text(encoding="utf-8")
)
_DECOMPOSITION = _UNICODE["decomposition"]
_COMBINING = _UNICODE["combiningClass"]
_LOWERCASE = _UNICODE["lowercase"]


def _decompose(character: str, output: list[str]) -> None:
    syllable = ord(character) - 0xAC00
    if 0 <= syllable < 11172:
        output.extend(
            (chr(0x1100 + syllable // 588), chr(0x1161 + (syllable % 588) // 28))
        )
        if syllable % 28:
            output.append(chr(0x11A7 + syllable % 28))
    elif character in _DECOMPOSITION:
        for part in _DECOMPOSITION[character]:
            _decompose(part, output)
    else:
        output.append(character)


def decomposed_search_text(value: str) -> str:
    characters: list[str] = []
    for character in value:
        _decompose(character, characters)
    for index in range(1, len(characters)):
        character = characters[index]
        combining = _COMBINING.get(character, 0)
        if combining == 0:
            continue
        position = index
        while position > 0 and _COMBINING.get(characters[position - 1], 0) > combining:
            characters[position] = characters[position - 1]
            position -= 1
        characters[position] = character
    return "".join(characters)


def _in_ranges(character: str, ranges: list[list[int]]) -> bool:
    point = ord(character)
    index = bisect_right(ranges, [point, 0x10FFFF]) - 1
    return index >= 0 and point <= ranges[index][1]


def _adjacent_cased(characters: str, index: int, direction: int) -> bool:
    position = index + direction
    while 0 <= position < len(characters):
        character = characters[position]
        if not _in_ranges(character, _UNICODE["caseIgnorable"]):
            return _in_ranges(character, _UNICODE["cased"])
        position += direction
    return False


def _normalize_decomposed_search_text(decomposed: str) -> str:
    characters = "".join(c for c in decomposed if not 0x0300 <= ord(c) <= 0x036F)
    return "".join(
        "ς"
        if c == "Σ"
        and _adjacent_cased(characters, i, -1)
        and not _adjacent_cased(characters, i, 1)
        else _LOWERCASE.get(c, c)
        for i, c in enumerate(characters)
    ).strip(JS_WHITESPACE)


def normalize_search_text(value: str) -> str:
    return _normalize_decomposed_search_text(decomposed_search_text(value))


def _name_key(railway: Railway) -> tuple[str, str]:
    decomposed = decomposed_search_text(railway.name)
    return _normalize_decomposed_search_text(decomposed), decomposed


def sort_railways_by_name(railways: Sequence[Railway]) -> list[Railway]:
    return sorted(railways, key=_name_key)


def sort_railways_by_code(railways: Sequence[Railway]) -> list[Railway]:
    return sorted(railways, key=lambda railway: railway.code)


def _is_code_query(query: str) -> bool:
    return bool(query) and query.isascii() and query.isdigit()


def _is_ready(query: str) -> bool:
    return (
        _is_code_query(query)
        or len(query.encode("utf-16-le", errors="surrogatepass")) >= 4
    )


def is_railway_query_ready(query: str) -> bool:
    return _is_ready(normalize_search_text(query))


def search_railways(
    railways: Sequence[Railway], query: str, limit: int = 20
) -> list[Railway]:
    query = normalize_search_text(query)
    if not _is_ready(query):
        return []
    if _is_code_query(query):
        return sorted(
            (railway for railway in railways if railway.code.startswith(query)),
            key=lambda railway: railway.code,
        )[:limit]
    matches = []
    for railway in railways:
        normalized, decomposed = _name_key(railway)
        if query in normalized:
            matches.append(
                ((not normalized.startswith(query), normalized, decomposed), railway)
            )
    matches.sort(key=lambda result: result[0])
    return [railway for _, railway in matches[:limit]]
