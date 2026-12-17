"""Canonical railway identities, records and PK input."""

import math
import re
from dataclasses import dataclass
from typing import Literal

MAX_SAFE_INTEGER = 2**53 - 1
PK = re.compile(r"([0-9]+)\+([0-9]{3})")
JS_WHITESPACE = "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def is_finite_number(value: object) -> bool:
    return type(value) is int or (type(value) is float and math.isfinite(value))


def is_integer(value: object) -> bool:
    return (
        is_finite_number(value)
        and abs(value) <= MAX_SAFE_INTEGER
        and (type(value) is int or value.is_integer())
    )


def is_unsigned_integer(value: object) -> bool:
    return is_integer(value) and value >= 0


def is_positive_integer(value: object) -> bool:
    return is_integer(value) and value > 0


def is_non_empty_string(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip(JS_WHITESPACE))


def is_canonical_railway_line_code(value: object) -> bool:
    return isinstance(value, str) and re.fullmatch(r"[0-9]{6}", value) is not None


def canonical_railway_line_code(value: str | int) -> str:
    if isinstance(value, str):
        if is_canonical_railway_line_code(value):
            return value
        raise ValueError("Railway line code must contain exactly six digits")
    if is_unsigned_integer(value) and value <= 999999:
        return f"{int(value):06d}"
    raise ValueError("Numeric railway line code must be between 0 and 999999")


is_railway_section_rank = is_positive_integer
is_kilometric_position = is_unsigned_integer


@dataclass(frozen=True)
class RailwaySectionId:
    line_code: str
    section_rank: int

    def __init__(self, line_code: str | int, section_rank: int):
        if not is_railway_section_rank(section_rank):
            raise ValueError("Railway section rank must be a positive integer")
        object.__setattr__(self, "line_code", canonical_railway_line_code(line_code))
        object.__setattr__(self, "section_rank", int(section_rank))

    @property
    def value(self) -> str:
        return f"{self.line_code}:{self.section_rank}"


@dataclass(frozen=True)
class MilestoneId:
    section_id: RailwaySectionId
    position_meters: int

    def __post_init__(self):
        if not is_kilometric_position(self.position_meters):
            raise ValueError("Milestone position must be a non-negative metre value")
        object.__setattr__(self, "position_meters", int(self.position_meters))

    @property
    def line_code(self) -> str:
        return self.section_id.line_code

    @property
    def section_rank(self) -> int:
        return self.section_id.section_rank

    @property
    def value(self) -> str:
        return f"{self.section_id.value}:{self.position_meters}"


@dataclass(frozen=True)
class MilestoneInput:
    kilometer: str
    metric: str


@dataclass(frozen=True)
class ParsedMilestoneLabel(MilestoneInput):
    position_meters: int | float


def parse_milestone_input_label(value: str) -> ParsedMilestoneLabel | None:
    match = PK.fullmatch(value)
    if match is None:
        return None
    kilometer, metric = match.groups()
    # User-entered PKs use binary64 arithmetic, including overflow to infinity.
    position = float(kilometer) * 1000 + float(metric)
    return ParsedMilestoneLabel(
        kilometer, metric, int(position) if is_integer(position) else position
    )


def parse_milestone_label(value: str) -> ParsedMilestoneLabel | None:
    parsed = parse_milestone_input_label(value)
    return (
        parsed
        if parsed is not None and is_kilometric_position(parsed.position_meters)
        else None
    )


def is_milestone_label_for_position(label: object, position: object) -> bool:
    if not isinstance(label, str) or not is_kilometric_position(position):
        return False
    parsed = parse_milestone_label(label)
    return parsed is not None and parsed.position_meters == position


@dataclass(frozen=True)
class RailwayMilestoneRange:
    minimum_label: str
    minimum_position_meters: int
    maximum_label: str
    maximum_position_meters: int

    def __post_init__(self):
        if (
            not is_milestone_label_for_position(
                self.minimum_label, self.minimum_position_meters
            )
            or not is_milestone_label_for_position(
                self.maximum_label, self.maximum_position_meters
            )
            or self.minimum_position_meters > self.maximum_position_meters
        ):
            raise ValueError("Railway section milestone range is invalid")


@dataclass(frozen=True)
class Incomplete:
    status: Literal["incomplete"] = "incomplete"


@dataclass(frozen=True)
class OutOfRange:
    range: RailwayMilestoneRange
    status: Literal["out-of-range"] = "out-of-range"


@dataclass(frozen=True)
class Ready:
    position_meters: int
    status: Literal["ready"] = "ready"


def sanitize_milestone_part(value: str, maximum_length: int | None = None) -> str:
    return re.sub(r"[^0-9]", "", value)[:maximum_length]


def parse_pasted_milestone(value: str) -> MilestoneInput | None:
    text = value.strip(JS_WHITESPACE)
    if text[:2].lower() == "pk":
        text = text[2:].lstrip(JS_WHITESPACE)
    parsed = parse_milestone_input_label(text)
    return (
        MilestoneInput(parsed.kilometer, parsed.metric) if parsed is not None else None
    )


def validate_milestone_input(
    limits: RailwayMilestoneRange | None,
    kilometer: str,
    metric: str,
) -> Incomplete | OutOfRange | Ready:
    parsed = parse_milestone_input_label(f"{kilometer}+{metric}")
    if limits is None or parsed is None:
        return Incomplete()
    position = parsed.position_meters
    if (
        position < limits.minimum_position_meters
        or position > limits.maximum_position_meters
    ):
        return OutOfRange(limits)
    return Ready(int(position))


def step_milestone_kilometer(
    limits: RailwayMilestoneRange | None,
    value: MilestoneInput,
    direction: Literal[-1, 1],
) -> MilestoneInput | None:
    if limits is None:
        return None
    metric = value.metric
    if direction == 1 and value.kilometer == "":
        kilometer = limits.minimum_position_meters // 1000
        if metric == "":
            metric = f"{limits.minimum_position_meters % 1000:03d}"
    elif re.fullmatch(r"[0-9]+", value.kilometer):
        stepped = float(value.kilometer) + direction
        if not is_unsigned_integer(stepped):
            return None
        kilometer = int(stepped)
    else:
        return None
    text = str(kilometer)
    if isinstance(validate_milestone_input(limits, text, metric), Ready):
        return MilestoneInput(text, metric)
    return None


def are_valid_recorded_section_endpoints(
    first: object, last: object, count: object
) -> bool:
    if not is_unsigned_integer(count):
        return False
    if count == 0:
        return first is None and last is None
    return (
        is_kilometric_position(first)
        and is_kilometric_position(last)
        and first <= last
        and (count != 1 or first == last)
    )


@dataclass(frozen=True)
class GeometryPresent:
    gaia_id: str
    railway_type: str
    status: Literal["present"] = "present"

    def __post_init__(self):
        if not is_non_empty_string(self.gaia_id) or not is_non_empty_string(
            self.railway_type
        ):
            raise ValueError("Railway section geometry metadata must be complete")


@dataclass(frozen=True)
class GeometryAbsent:
    status: Literal["absent"] = "absent"


@dataclass(frozen=True)
class RailwaySectionInput:
    section_rank: int
    geometry: GeometryPresent | GeometryAbsent
    milestone_range: RailwayMilestoneRange | None = None


@dataclass(frozen=True)
class RailwaySection:
    railway: "Railway"
    id: RailwaySectionId
    geometry: GeometryPresent | GeometryAbsent
    milestone_range: RailwayMilestoneRange | None

    kind = "railway-section"

    @property
    def name(self) -> str:
        return self.railway.name

    @property
    def line_code(self) -> str:
        return self.id.line_code

    @property
    def section_rank(self) -> int:
        return self.id.section_rank


@dataclass(frozen=True, eq=False)
class Railway:
    code: str
    name: str
    sections: tuple[RailwaySection, ...]

    def __init__(
        self,
        code: str | int,
        name: str,
        sections: list[RailwaySectionInput] | tuple[RailwaySectionInput, ...],
    ):
        if not is_non_empty_string(name):
            raise ValueError("Railway name must not be empty")
        if not sections:
            raise ValueError("Railway must contain at least one section")
        code = canonical_railway_line_code(code)
        records = [
            RailwaySection(
                self,
                RailwaySectionId(code, item.section_rank),
                item.geometry,
                item.milestone_range,
            )
            for item in sections
        ]
        records.sort(key=lambda item: item.section_rank)
        if len({item.section_rank for item in records}) != len(records):
            raise ValueError(f"Railway {code} contains duplicate section ranks")
        object.__setattr__(self, "code", code)
        object.__setattr__(self, "name", name)
        object.__setattr__(self, "sections", tuple(records))


def is_latitude(value: object) -> bool:
    return is_finite_number(value) and -90 <= value <= 90


def is_longitude(value: object) -> bool:
    return is_finite_number(value) and -180 <= value <= 180


@dataclass(frozen=True)
class GeographicCoordinates:
    latitude: float
    longitude: float

    def __post_init__(self):
        if not is_latitude(self.latitude) or not is_longitude(self.longitude):
            raise ValueError("Geographic coordinates are invalid")


@dataclass(frozen=True)
class Milestone:
    id: MilestoneId
    coordinates: GeographicCoordinates
    label: str

    kind = "milestone"

    def __post_init__(self):
        if not self.label:
            raise ValueError("Milestone label must not be empty")
        if not is_milestone_label_for_position(self.label, self.id.position_meters):
            raise ValueError("Milestone label and position must agree")

    @property
    def line_code(self) -> str:
        return self.id.line_code

    @property
    def section_rank(self) -> int:
        return self.id.section_rank

    @property
    def position_meters(self) -> int:
        return self.id.position_meters

    @property
    def kilometer(self) -> int:
        return self.position_meters // 1000

    def to_geojson(self) -> dict:
        return {
            "type": "Feature",
            "id": self.id.value,
            "geometry": {
                "type": "Point",
                "coordinates": [self.coordinates.longitude, self.coordinates.latitude],
            },
            "properties": {
                "label": self.label,
                "lineCode": self.line_code,
                "sectionRank": self.section_rank,
                "positionMeters": self.position_meters,
            },
        }


@dataclass(frozen=True)
class RailwayMilestoneBounds:
    first: Milestone | None = None
    last: Milestone | None = None


@dataclass(frozen=True)
class MilestoneNeighbours:
    current: Milestone
    position_in_section: int
    total: int
    previous: Milestone | None = None
    next: Milestone | None = None
