"""Validation against the packaged railway and exchange JSON Schemas."""

import calendar
import json
import re
from functools import lru_cache
from importlib.resources import files

from jsonschema import Draft7Validator, FormatChecker
from referencing import Registry, Resource

from .domain import JS_WHITESPACE

_TIMESTAMP = re.compile(
    r"([0-9]{4})-([0-9]{2})-([0-9]{2})[tT"
    + re.escape(JS_WHITESPACE)
    + r"]([0-9]{2}):([0-9]{2}):([0-9]{2}(?:\.[0-9]+)?)Z"
)


def _date_time(value: object) -> bool:
    # The exchange schema requires UTC. Match its TypeScript format checker,
    # including year zero and leap seconds in the final minute of the day.
    if not isinstance(value, str):
        return True
    match = _TIMESTAMP.fullmatch(value)
    if match is None:
        return False
    year, month, day, hour, minute = map(int, match.groups()[:-1])
    second = float(match[6])
    return (
        1 <= month <= 12
        and 1 <= day <= calendar.monthrange(year, month)[1]
        and hour <= 23
        and minute <= 59
        and (second < 60 or (hour == 23 and minute == 59 and second < 61))
    )


@lru_cache(maxsize=2)
def _validator(name: str) -> Draft7Validator:
    directory = files(__package__).joinpath("data")
    schemas = [
        json.loads(
            directory.joinpath(f"{kind}-v1.schema.json").read_text(encoding="utf-8")
        )
        for kind in ("railway", "exchange")
    ]
    registry = Registry().with_resources(
        (schema["$id"], Resource.from_contents(schema)) for schema in schemas
    )
    formats = FormatChecker(formats=())
    formats.checks("date-time")(_date_time)
    return Draft7Validator(
        schemas[0 if name == "railway" else 1],
        registry=registry,
        format_checker=formats,
    )


def validate_railway_record(value: object) -> None:
    _validator("railway").validate(value)


def validate_exchange_message(value: object) -> None:
    _validator("exchange").validate(value)
