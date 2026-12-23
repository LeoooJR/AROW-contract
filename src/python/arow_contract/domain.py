"""Canonical railway identities, records and PK input."""

import dataclasses
import math
import operator
import re
from typing import Literal, TypedDict

METRES_PER_KILOMETRE = 1000
MAX_SAFE_INTEGER = 2**53 - 1
PK = re.compile(r"([0-9]+)\+([0-9]{3})")
JS_WHITESPACE = "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def is_finite_number(value: object) -> bool:
    """Apply JavaScript number semantics at the Python boundary, including the exclusion of booleans."""
    return type(value) is int or (type(value) is float and math.isfinite(value))


def is_integer(value: object) -> bool:
    """Recognize values that can represent an exact JavaScript integer."""
    return (
        is_finite_number(value)
        and abs(value) <= MAX_SAFE_INTEGER
        and (type(value) is int or value.is_integer())
    )


def is_unsigned_integer(value: object) -> bool:
    """Validate non-negative counts and positions shared with TypeScript."""
    return is_integer(value) and value >= 0


def is_positive_integer(value: object) -> bool:
    """Validate one-based ranks, ordinals and counts shared with TypeScript."""
    return is_integer(value) and value > 0


def is_non_empty_string(value: object) -> bool:
    """Reject strings composed solely of ECMAScript whitespace."""
    return isinstance(value, str) and bool(value.strip(JS_WHITESPACE))


def is_canonical_railway_line_code(value: object) -> bool:
    """Check whether a line code is suitable for storage and lookup without normalization."""
    return (
        isinstance(value, str) and re.fullmatch(r"[0-9]{6}", string=value) is not None
    )


def canonical_railway_line_code(value: str | int) -> str:
    """Pad numeric source codes while requiring string codes to already be canonical."""
    if isinstance(value, str):
        if is_canonical_railway_line_code(value):
            return value
        raise ValueError("Railway line code must contain exactly six digits")
    if is_unsigned_integer(value) and value <= 999999:
        return f"{int(value):06d}"
    raise ValueError("Numeric railway line code must be between 0 and 999999")


is_railway_section_rank = is_positive_integer
is_kilometric_position = is_unsigned_integer


@dataclasses.dataclass(frozen=True)
class RailwaySectionId:
    line_code: str
    section_rank: int

    def __init__(
        self: "RailwaySectionId", line_code: str | int, section_rank: int
    ) -> None:
        """Normalize source codes and enforce one-based section ranks at the identity boundary."""
        if not is_railway_section_rank(section_rank):
            raise ValueError("Railway section rank must be a positive integer")
        object.__setattr__(self, "line_code", canonical_railway_line_code(line_code))
        object.__setattr__(self, "section_rank", int(section_rank))

    @property
    def value(self: "RailwaySectionId") -> str:
        """Provide the portable section key used in GeoJSON and logs."""
        return f"{self.line_code}:{self.section_rank}"


@dataclasses.dataclass(frozen=True)
class MilestoneId:
    section_id: RailwaySectionId
    position_meters: int

    def __post_init__(self: "MilestoneId") -> None:
        """Store the PK as exact metres before deriving the portable identity."""
        if not is_kilometric_position(self.position_meters):
            raise ValueError("Milestone position must be a non-negative metre value")
        object.__setattr__(self, "position_meters", int(self.position_meters))

    @property
    def line_code(self: "MilestoneId") -> str:
        """Expose the line component used when binding milestone queries."""
        return self.section_id.line_code

    @property
    def section_rank(self: "MilestoneId") -> int:
        """Expose the section component used when binding milestone queries."""
        return self.section_id.section_rank

    @property
    def value(self: "MilestoneId") -> str:
        """Provide the portable point key used in GeoJSON and exchange records."""
        return f"{self.section_id.value}:{self.position_meters}"


@dataclasses.dataclass(frozen=True)
class MilestoneInput:
    kilometer: str
    metric: str


@dataclasses.dataclass(frozen=True)
class ParsedMilestoneLabel(MilestoneInput):
    position_meters: int | float


def parse_milestone_input_label(value: str) -> ParsedMilestoneLabel | None:
    """Interpret PK input with the binary64 arithmetic shared by the two apps."""
    match = PK.fullmatch(value)
    if match is None:
        return None
    kilometer, metric = match.groups()
    # User-entered PKs use binary64 arithmetic, including overflow to infinity.
    position = float(kilometer) * METRES_PER_KILOMETRE + float(metric)
    return ParsedMilestoneLabel(
        kilometer,
        metric=metric,
        position_meters=int(position) if is_integer(position) else position,
    )


def parse_milestone_label(value: str) -> ParsedMilestoneLabel | None:
    """Exclude PK values that cannot be represented exactly in stored identities."""
    parsed = parse_milestone_input_label(value)
    return (
        parsed
        if parsed is not None and is_kilometric_position(parsed.position_meters)
        else None
    )


def is_milestone_label_for_position(label: object, position: object) -> bool:
    """Detect when a displayed PK disagrees with its stored position."""
    if not isinstance(label, str) or not is_kilometric_position(position):
        return False
    parsed = parse_milestone_label(label)
    return parsed is not None and parsed.position_meters == position


@dataclasses.dataclass(frozen=True)
class RailwayMilestoneRange:
    minimum_label: str
    minimum_position_meters: int
    maximum_label: str
    maximum_position_meters: int

    def __post_init__(self: "RailwayMilestoneRange") -> None:
        """Ensure the display labels and ordered endpoints describe the same section range."""
        if (
            not is_milestone_label_for_position(
                self.minimum_label, position=self.minimum_position_meters
            )
            or not is_milestone_label_for_position(
                self.maximum_label, position=self.maximum_position_meters
            )
            or self.minimum_position_meters > self.maximum_position_meters
        ):
            raise ValueError("Railway section milestone range is invalid")


@dataclasses.dataclass(frozen=True)
class Incomplete:
    status: Literal["incomplete"] = "incomplete"


@dataclasses.dataclass(frozen=True)
class OutOfRange:
    range: RailwayMilestoneRange
    status: Literal["out-of-range"] = "out-of-range"


@dataclasses.dataclass(frozen=True)
class Ready:
    position_meters: int
    status: Literal["ready"] = "ready"


def sanitize_milestone_part(value: str, maximum_length: int | None = None) -> str:
    """Keep only ASCII digits in a PK field and enforce its optional display length."""
    return re.sub(r"[^0-9]", repl="", string=value)[:maximum_length]


def parse_pasted_milestone(value: str) -> MilestoneInput | None:
    """Accept a pasted PK with the prefix and whitespace users commonly copy."""
    text = value.strip(JS_WHITESPACE)
    if text[:2].lower() == "pk":
        text = text[2:].lstrip(JS_WHITESPACE)
    parsed = parse_milestone_input_label(text)
    return (
        MilestoneInput(parsed.kilometer, metric=parsed.metric)
        if parsed is not None
        else None
    )


def validate_milestone_input(
    limits: RailwayMilestoneRange | None,
    kilometer: str,
    metric: str,
) -> Incomplete | OutOfRange | Ready:
    """Distinguish incomplete fields from a known position outside the selected section."""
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
    """Advance the kilometre field while keeping the result within recorded bounds."""
    if limits is None:
        return None
    metric = value.metric
    if direction == 1 and value.kilometer == "":
        kilometer = limits.minimum_position_meters // METRES_PER_KILOMETRE
        if metric == "":
            metric = f"{limits.minimum_position_meters % METRES_PER_KILOMETRE:03d}"
    elif re.fullmatch(r"[0-9]+", string=value.kilometer):
        stepped = float(value.kilometer) + direction
        if not is_unsigned_integer(stepped):
            return None
        kilometer = int(stepped)
    else:
        return None
    text = str(kilometer)
    if isinstance(
        validate_milestone_input(limits, kilometer=text, metric=metric), Ready
    ):
        return MilestoneInput(text, metric=metric)
    return None


def are_valid_recorded_section_endpoints(
    first: object, last: object, count: object
) -> bool:
    """Enforce the SQLite endpoint invariant for empty, singleton and populated sections."""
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


@dataclasses.dataclass(frozen=True)
class GeometryPresent:
    gaia_id: str
    railway_type: str
    status: Literal["present"] = "present"

    def __post_init__(self: "GeometryPresent") -> None:
        """Require identifying metadata before treating a section as having drawable geometry."""
        if not is_non_empty_string(self.gaia_id) or not is_non_empty_string(
            self.railway_type
        ):
            raise ValueError("Railway section geometry metadata must be complete")


@dataclasses.dataclass(frozen=True)
class GeometryAbsent:
    status: Literal["absent"] = "absent"


@dataclasses.dataclass(frozen=True)
class RailwaySectionInput:
    section_rank: int
    geometry: GeometryPresent | GeometryAbsent
    milestone_range: RailwayMilestoneRange | None = None


@dataclasses.dataclass(frozen=True)
class RailwaySection:
    railway: "Railway"
    id: RailwaySectionId
    geometry: GeometryPresent | GeometryAbsent
    milestone_range: RailwayMilestoneRange | None

    kind = "railway-section"

    @property
    def name(self: "RailwaySection") -> str:
        """Use the parent line's name for all its sections."""
        return self.railway.name

    @property
    def line_code(self: "RailwaySection") -> str:
        """Expose the line component of the section's portable identity."""
        return self.id.line_code

    @property
    def section_rank(self: "RailwaySection") -> int:
        """Expose the one-based ordering key within the parent line."""
        return self.id.section_rank


@dataclasses.dataclass(frozen=True, eq=False)
class Railway:
    code: str
    name: str
    sections: tuple[RailwaySection, ...]

    def __init__(
        self: "Railway",
        code: str | int,
        name: str,
        sections: list[RailwaySectionInput] | tuple[RailwaySectionInput, ...],
    ) -> None:
        """Build a complete line with a stable rank order and a common parent for its sections."""
        if not is_non_empty_string(name):
            raise ValueError("Railway name must not be empty")
        if not sections:
            raise ValueError("Railway must contain at least one section")
        canonical_code = canonical_railway_line_code(code)
        records = [
            RailwaySection(
                self,
                id=RailwaySectionId(canonical_code, section_rank=item.section_rank),
                geometry=item.geometry,
                milestone_range=item.milestone_range,
            )
            for item in sections
        ]
        records.sort(key=operator.attrgetter("section_rank"))
        if len({item.section_rank for item in records}) != len(records):
            raise ValueError(
                f"Railway {canonical_code} contains duplicate section ranks"
            )
        object.__setattr__(self, "code", canonical_code)
        object.__setattr__(self, "name", name)
        object.__setattr__(self, "sections", tuple(records))


def is_latitude(value: object) -> bool:
    """Validate the north–south component of a geographic position."""
    return is_finite_number(value) and -90 <= value <= 90


def is_longitude(value: object) -> bool:
    """Validate the east–west component of a geographic position."""
    return is_finite_number(value) and -180 <= value <= 180


@dataclasses.dataclass(frozen=True)
class GeographicCoordinates:
    latitude: float
    longitude: float

    def __post_init__(self: "GeographicCoordinates") -> None:
        """Reject positions outside the geographic coordinate system."""
        if not is_latitude(self.latitude) or not is_longitude(self.longitude):
            raise ValueError("Geographic coordinates are invalid")


class MilestonePointGeometry(TypedDict):
    type: Literal["Point"]
    coordinates: list[float]


class MilestoneFeatureProperties(TypedDict):
    label: str
    lineCode: str
    sectionRank: int
    positionMeters: int


class MilestoneFeature(TypedDict):
    type: Literal["Feature"]
    id: str
    geometry: MilestonePointGeometry
    properties: MilestoneFeatureProperties


@dataclasses.dataclass(frozen=True)
class Milestone:
    id: MilestoneId
    coordinates: GeographicCoordinates
    label: str

    kind = "milestone"

    def __post_init__(self: "Milestone") -> None:
        """Require the source label and portable identity to describe the same PK."""
        if not self.label:
            raise ValueError("Milestone label must not be empty")
        if not is_milestone_label_for_position(
            self.label, position=self.id.position_meters
        ):
            raise ValueError("Milestone label and position must agree")

    @property
    def line_code(self: "Milestone") -> str:
        """Expose the owning line for map and database consumers."""
        return self.id.line_code

    @property
    def section_rank(self: "Milestone") -> int:
        """Expose the section rank used to disambiguate duplicate PK labels."""
        return self.id.section_rank

    @property
    def position_meters(self: "Milestone") -> int:
        """Expose the exact PK used for database ordering and lookup."""
        return self.id.position_meters

    @property
    def kilometer(self: "Milestone") -> int:
        """Provide the whole kilometre component shown in PK inputs."""
        return self.position_meters // METRES_PER_KILOMETRE

    def to_geojson(self: "Milestone") -> MilestoneFeature:
        """Serialize the point with the identity metadata needed to decode a map selection."""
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


@dataclasses.dataclass(frozen=True)
class RailwayMilestoneBounds:
    first: Milestone | None = None
    last: Milestone | None = None


@dataclasses.dataclass(frozen=True)
class MilestoneNeighbours:
    current: Milestone
    position_in_section: int
    total: int
    previous: Milestone | None = None
    next: Milestone | None = None
