"""Portable catalogue search using the same versioned Unicode data as TypeScript."""

import bisect
import json
import operator
from collections.abc import Sequence
from importlib import resources

from .domain import JS_WHITESPACE, Railway

_UNICODE = json.loads(
    resources.files(__package__)
    .joinpath("data", "search-unicode.json")
    .read_text(encoding="utf-8")
)
_DECOMPOSITION = _UNICODE["decomposition"]
_COMBINING = _UNICODE["combiningClass"]
_LOWERCASE = _UNICODE["lowercase"]
DEFAULT_SEARCH_LIMIT = 20
MINIMUM_NAME_QUERY_CODE_UNITS = 2


def _decompose(character: str, output: list[str]) -> None:
    """Expand Unicode decomposition trees in their defined order, including algorithmic Hangul."""
    syllable = ord(character) - 0xAC00
    if 0 <= syllable < 11172:
        output.extend(
            (chr(0x1100 + syllable // 588), chr(0x1161 + (syllable % 588) // 28))
        )
        if syllable % 28:
            output.append(chr(0x11A7 + syllable % 28))
    elif character in _DECOMPOSITION:
        for part in _DECOMPOSITION[character]:
            _decompose(part, output=output)
    else:
        output.append(character)


def decomposed_search_text(value: str) -> str:
    """Build a canonical decomposition using the packaged Unicode version."""
    characters: list[str] = []
    for character in value:
        _decompose(character, output=characters)
    for index in range(1, len(characters)):
        character = characters[index]
        combining = _COMBINING.get(character, 0)
        if combining:
            _insert_combining_character(
                characters, index=index, character=character, combining=combining
            )
    return "".join(characters)


def _insert_combining_character(
    characters: list[str], index: int, character: str, combining: int
) -> None:
    """Keep combining marks in stable canonical order within their starter."""
    for position in range(index, 0, -1):
        previous = characters[position - 1]
        if _COMBINING.get(previous, 0) <= combining:
            characters[position] = character
            return
        characters[position] = previous
    characters[0] = character


def _in_ranges(character: str, ranges: list[list[int]]) -> bool:
    """Use sorted Unicode ranges to test a casing property."""
    point = ord(character)
    index = bisect.bisect_right(ranges, x=[point, 0x10FFFF]) - 1
    return index >= 0 and point <= ranges[index][1]


def _adjacent_cased(characters: str, index: int, direction: int) -> bool:
    """Skip case-ignorable characters when determining Greek sigma context."""
    stop = len(characters) if direction == 1 else -1
    for position in range(index + direction, stop, direction):
        character = characters[position]
        if not _in_ranges(character, ranges=_UNICODE["caseIgnorable"]):
            return _in_ranges(character, ranges=_UNICODE["cased"])
    return False


def _normalize_decomposed_search_text(decomposed: str) -> str:
    """Remove search accents and apply the common casing and whitespace rules."""
    characters = "".join(c for c in decomposed if not 0x0300 <= ord(c) <= 0x036F)
    return "".join(
        _lowercase_character(characters, index=i, character=character)
        for i, character in enumerate(characters)
    ).strip(JS_WHITESPACE)


def _lowercase_character(characters: str, index: int, character: str) -> str:
    """Apply the contextual lowercase mapping for Greek final sigma."""
    is_final_sigma = (
        character == "Σ"
        and _adjacent_cased(characters, index=index, direction=-1)
        and not _adjacent_cased(characters, index=index, direction=1)
    )
    return "ς" if is_final_sigma else _LOWERCASE.get(character, character)


def normalize_search_text(value: str) -> str:
    """Build the value used for case- and accent-insensitive railway search."""
    return _normalize_decomposed_search_text(decomposed_search_text(value))


def _name_key(railway: Railway) -> tuple[str, str]:
    """Keep the decomposed spelling as the tie-breaker for equivalent search names."""
    decomposed = decomposed_search_text(railway.name)
    return _normalize_decomposed_search_text(decomposed), decomposed


def sort_railways_by_name(railways: Sequence[Railway]) -> list[Railway]:
    """Use language-independent railway name order in both apps."""
    return sorted(railways, key=_name_key)


def sort_railways_by_code(railways: Sequence[Railway]) -> list[Railway]:
    """Order by canonical line code for deterministic numeric results."""
    return sorted(railways, key=operator.attrgetter("code"))


def _is_code_query(query: str) -> bool:
    """Distinguish the ASCII digits allowed in an SNCF code query."""
    return bool(query) and query.isascii() and query.isdigit()


def _is_ready(query: str) -> bool:
    """Apply the catalogue's minimum input lengths using ECMAScript code units."""
    return (
        _is_code_query(query)
        or len(query.encode("utf-16-le", errors="surrogatepass"))
        >= 2 * MINIMUM_NAME_QUERY_CODE_UNITS
    )


def is_railway_query_ready(query: str) -> bool:
    """Let callers defer catalogue search until enough input is present."""
    return _is_ready(normalize_search_text(query))


def search_railways(
    railways: Sequence[Railway], query: str, limit: int = DEFAULT_SEARCH_LIMIT
) -> list[Railway]:
    """Match line-code prefixes or rank railway names by prefix and portable name order."""
    normalized_query = normalize_search_text(query)
    if not _is_ready(normalized_query):
        return []
    if _is_code_query(normalized_query):
        return sorted(
            (
                railway
                for railway in railways
                if railway.code.startswith(normalized_query)
            ),
            key=operator.attrgetter("code"),
        )[:limit]
    matches = []
    for railway in railways:
        normalized, decomposed = _name_key(railway)
        if normalized_query in normalized:
            matches.append(
                (
                    (
                        not normalized.startswith(normalized_query),
                        normalized,
                        decomposed,
                    ),
                    railway,
                )
            )
    matches.sort(key=operator.itemgetter(0))
    return [railway for _, railway in matches[:limit]]
