"""Invoke the installed Python API using the shared parity representations."""

from __future__ import annotations

import dataclasses
import json
import math
import re
import sqlite3
import sys
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Literal

from arow_contract import domain, geography, geometry, reference, search, snapshot, wire
from jsonschema.exceptions import ValidationError


def _camel(name: str) -> str:
    """Translate Python field names to the fixture comparison convention."""
    return re.sub(r"_([a-z])", repl=_uppercase_word, string=name)


def _uppercase_word(match: re.Match[str]) -> str:
    """Replace the underscore with the next word's uppercase initial."""
    return match[1].upper()


def _snake(name: str) -> str:
    """Translate fixture keys to Python constructor names."""
    return re.sub(r"[A-Z]", repl=_prefix_snake_word, string=name)


def _prefix_snake_word(match: re.Match[str]) -> str:
    """Mark each camel-case word boundary with an underscore."""
    return f"_{match[0].lower()}"


def _value(value: object) -> object:
    """Expose dataclass fields in the fixture comparison convention."""
    if dataclasses.is_dataclass(value):
        return {
            _camel(field.name): getattr(value, field.name)
            for field in dataclasses.fields(value)
        }
    return value


def _numbers(value: object) -> object:
    """Recursively tag values that the comparison JSON cannot represent directly."""
    if isinstance(value, float):
        if math.isnan(value):
            return {"$number": "NaN"}
        if math.isinf(value):
            return {"$number": "Infinity" if value > 0 else "-Infinity"}
        if value == 0 and math.copysign(1, value) < 0:
            return {"$number": "-0"}
    if isinstance(value, dict):
        return {key: _numbers(item) for key, item in value.items()}
    if isinstance(value, (tuple, list)):
        return [_numbers(item) for item in value]
    return (
        _value(value)
        if not dataclasses.is_dataclass(value)
        else _numbers(_value(value))
    )


def _limit(value: dict[str, str | int] | None) -> domain.RailwayMilestoneRange | None:
    """Construct a domain range when a fixture supplies section bounds."""
    return (
        None
        if value is None
        else domain.RailwayMilestoneRange(
            **{_snake(k): item for k, item in value.items()}
        )
    )


def _id(code: str | int, rank: int, position: int) -> domain.MilestoneId:
    """Construct the portable milestone identity from fixture input."""
    return domain.MilestoneId(
        domain.RailwaySectionId(code, section_rank=rank), position_meters=position
    )


def _point(value: domain.Milestone | None) -> domain.MilestoneFeature | None:
    """Represent a missing milestone consistently across the two runtimes."""
    return value.to_geojson() if value is not None else None


def _bounds(
    value: domain.RailwayMilestoneBounds,
) -> dict[str, domain.MilestoneFeature | None]:
    """Expose both endpoints in the portable comparison shape."""
    return {"first": _point(value.first), "last": _point(value.last)}


def _neighbours(value: domain.MilestoneNeighbours | None) -> dict[str, object] | None:
    """Encode adjacent points and their navigation metadata for comparison."""
    if value is None:
        return None
    return {
        "current": _point(value.current),
        "previous": _point(value.previous),
        "next": _point(value.next),
        "positionInSection": value.position_in_section,
        "total": value.total,
    }


def _section(value: domain.RailwaySection | None) -> dict[str, object] | None:
    """Expose section metadata with the fixture's nullable range field."""
    if value is None:
        return None
    return {
        "id": value.id.value,
        "name": value.name,
        "geometry": _value(value.geometry),
        "range": _value(value.milestone_range),
    }


def _line(value: domain.Railway) -> dict[str, object]:
    """Keep catalogue results in a finite shape by omitting the section's parent reference."""
    return {
        "code": value.code,
        "name": value.name,
        "sections": [_section(item) for item in value.sections],
    }


def _lines(values: list[tuple[str, str]]) -> list[domain.Railway]:
    """Create valid one-section railways from the fixture's line identities and names."""
    return [
        domain.Railway(
            code,
            name=name,
            sections=[domain.RailwaySectionInput(1, geometry=domain.GeometryAbsent())],
        )
        for code, name in values
    ]


def _wire(validator: Callable[[object], None], value: object) -> bool:
    """Compare acceptance of fixture data without tying results to validator message wording."""
    try:
        validator(value)
    except ValidationError:
        return False
    return True


def section_id(code: str | int, rank: int) -> str:
    """Expose the canonical section identity to the fixture comparison."""
    return domain.RailwaySectionId(code, section_rank=rank).value


def milestone_id(code: str | int, rank: int, position: int) -> str:
    """Expose the canonical milestone identity to the fixture comparison."""
    return _id(code, rank=rank, position=position).value


def validate_pk(
    limits: dict[str, str | int] | None, kilometer: str, metric: str
) -> domain.Incomplete | domain.OutOfRange | domain.Ready:
    """Classify fixture input against the decoded section limits."""
    return domain.validate_milestone_input(
        _limit(limits), kilometer=kilometer, metric=metric
    )


def step_pk(
    limits: dict[str, str | int] | None,
    value: dict[str, str],
    direction: Literal[-1, 1],
) -> domain.MilestoneInput | None:
    """Build the input record needed to step a fixture PK."""
    return domain.step_milestone_kilometer(
        _limit(limits), value=domain.MilestoneInput(**value), direction=direction
    )


def make_coordinates(value: dict[str, float]) -> domain.GeographicCoordinates:
    """Run coordinate validation on the fixture's JSON fields."""
    return domain.GeographicCoordinates(**value)


def format_coordinates(value: dict[str, float], west: Literal["O", "W"]) -> str:
    """Format a fixture coordinate using its expected west abbreviation."""
    return geography.format_geographic_coordinates(
        domain.GeographicCoordinates(**value), west=west
    )


def format_location(value: dict[str, float | None]) -> str:
    """Compare location labels using the fixture's accuracy field."""
    return geography.format_location_descriptor(
        domain.GeographicCoordinates(value["latitude"], longitude=value["longitude"]),
        accuracy=value["accuracy"],
    )


def display_classes() -> dict[int, tuple[int, ...]]:
    """Expose the map zoom policy to the fixture comparison."""
    return reference.MILESTONE_DISPLAY_CLASSES


def map_point(row: object, context: str) -> domain.MilestoneFeature | None:
    """Compare a database point in its portable feature representation."""
    return _point(reference.milestone_from_database_row(row, context=context))


def map_bounds(rows: list[object]) -> dict[str, domain.MilestoneFeature | None]:
    """Encode boundary rows for fixture comparison."""
    return _bounds(reference.milestone_rows_to_bounds(rows))


def map_neighbours(
    current: object, previous: object, following: object
) -> dict[str, object] | None:
    """Compare neighbouring point rows using the shared response shape."""
    return _neighbours(
        reference.milestone_rows_to_neighbours(
            current, previous=previous, following=following
        )
    )


def map_catalogue(rows: list[dict[str, object]]) -> list[dict[str, object]]:
    """Encode the catalogue assembled from fixture rows."""
    return [
        _line(value) for value in reference.searchable_section_rows_to_railways(rows)
    ]


def decode_milestone(feature: dict[str, object]) -> domain.MilestoneFeature | None:
    """Compare point decoding and canonical re-encoding in one fixture."""
    return _point(geometry.milestone_from_feature(feature))


def decode_section(feature: dict[str, object]) -> dict[str, object] | None:
    """Translate a rendered section to the comparison shape."""
    return _section(geometry.railway_from_feature(feature))


def encode_milestone(
    identity: tuple[str | int, int, int], coords: dict[str, float], label: str
) -> domain.MilestoneFeature | None:
    """Build a domain point from the fixture's identity, coordinates and label."""
    return _point(
        domain.Milestone(
            _id(*identity),
            coordinates=domain.GeographicCoordinates(**coords),
            label=label,
        )
    )


def sort_name(lines: list[tuple[str, str]]) -> list[str]:
    """Compare catalogue name order using stable line identities."""
    return [item.code for item in search.sort_railways_by_name(_lines(lines))]


def sort_code(lines: list[tuple[str, str]]) -> list[str]:
    """Compare catalogue code order using stable line identities."""
    return [item.code for item in search.sort_railways_by_code(_lines(lines))]


def search_lines(
    lines: list[tuple[str, str]], query: str, limit: int = search.DEFAULT_SEARCH_LIMIT
) -> list[str]:
    """Compare search ranking without including generated fixture sections."""
    return [
        item.code
        for item in search.search_railways(_lines(lines), query=query, limit=limit)
    ]


def railway_wire(value: object) -> bool:
    """Reduce railway schema validation to the fixture's acceptance flag."""
    return _wire(wire.validate_railway_record, value=value)


def exchange_wire(value: object) -> bool:
    """Reduce exchange schema validation to the fixture's acceptance flag."""
    return _wire(wire.validate_exchange_message, value=value)


_OPERATIONS = {
    "line_code": domain.canonical_railway_line_code,
    "is_line_code": domain.is_canonical_railway_line_code,
    "section_id": section_id,
    "section_rank": domain.is_railway_section_rank,
    "milestone_id": milestone_id,
    "valid_position": domain.is_kilometric_position,
    "parse_pk": domain.parse_milestone_label,
    "parse_input_label": domain.parse_milestone_input_label,
    "label_matches": domain.is_milestone_label_for_position,
    "paste_pk": domain.parse_pasted_milestone,
    "sanitize": domain.sanitize_milestone_part,
    "validate_pk": validate_pk,
    "step_pk": step_pk,
    "degrees": geography.normalize_degrees,
    "longitude": geography.normalize_longitude,
    "viewport": geography.normalized_viewport_bounds,
    "valid_viewport": geography.has_valid_viewport_bounds,
    "coordinates": make_coordinates,
    "position_issue": geography.geojson_position_issue,
    "coordinates_from_position": geography.geographic_coordinates_from_position,
    "format_coordinate": geography.format_coordinate,
    "format_coordinates": format_coordinates,
    "format_location": format_location,
    "visibility_class": reference.milestone_visibility_class_for_position,
    "is_visibility_class": reference.is_milestone_visibility_class,
    "display_classes": display_classes,
    "endpoints": domain.are_valid_recorded_section_endpoints,
    "point_row": reference.decode_kilometric_point_database_row,
    "section_row": reference.decode_railway_section_database_row,
    "map_point": map_point,
    "map_bounds": map_bounds,
    "map_neighbours": map_neighbours,
    "map_catalogue": map_catalogue,
    "decode_milestone": decode_milestone,
    "decode_section": decode_section,
    "encode_milestone": encode_milestone,
    "normalize_geojson": geometry.normalize_railway_geojson,
    "parse_geojson": geometry.parse_railway_sections,
    "normalize_text": search.normalize_search_text,
    "query_ready": search.is_railway_query_ready,
    "sort_name": sort_name,
    "sort_code": sort_code,
    "search": search_lines,
    "railway_wire": railway_wire,
    "exchange_wire": exchange_wire,
}


@dataclasses.dataclass(frozen=True)
class BundleOperations:
    folder: Path
    database: Path
    summary: snapshot.SnapshotSummary
    repository: reference.RailwayReferenceRepository

    def bindings(self: BundleOperations) -> dict[str, Callable[..., object]]:
        """Bind fixture queries to the bundle opened for this request."""
        return {
            "find_milestone": self.find_milestone,
            "find_bounds": self.find_bounds,
            "find_neighbours": self.find_neighbours,
            "find_visible": self.find_visible,
            "load_catalogue": self.load_catalogue,
            "search_catalogue": self.search_catalogue,
            "validate_database": self.validate_database,
            "validate_assets": self.validate_assets,
        }

    def find_milestone(
        self: BundleOperations, code: str | int, rank: int, position: int
    ) -> domain.MilestoneFeature | None:
        """Compare exact lookup against the open reference bundle."""
        return _point(
            self.repository.find_milestone(_id(code, rank=rank, position=position))
        )

    def find_bounds(
        self: BundleOperations, code: str | int, rank: int
    ) -> dict[str, domain.MilestoneFeature | None]:
        """Compare the recorded bounds of a section in the open bundle."""
        return _bounds(
            self.repository.find_railway_milestone_bounds(
                domain.RailwaySectionId(code, section_rank=rank)
            )
        )

    def find_neighbours(
        self: BundleOperations, code: str | int, rank: int, position: int
    ) -> dict[str, object] | None:
        """Compare neighbour lookup against the open reference bundle."""
        return _neighbours(
            self.repository.find_milestone_neighbours(
                _id(code, rank=rank, position=position)
            )
        )

    def find_visible(
        self: BundleOperations,
        bounds: geography.GeographicBounds,
        classes: list[reference.VisibilityClass],
    ) -> list[domain.MilestoneFeature | None]:
        """Compare points selected by the viewport and zoom policy."""
        return [
            _point(value)
            for value in self.repository.find_visible_milestones(
                bounds, classes=classes
            )
        ]

    def load_catalogue(self: BundleOperations) -> list[dict[str, object]]:
        """Compare the persisted catalogue in its display order."""
        return [
            _line(value)
            for value in search.sort_railways_by_name(
                self.repository.load_searchable_railways()
            )
        ]

    def search_catalogue(self: BundleOperations, query: str) -> list[str]:
        """Compare ranked identities from the persisted catalogue."""
        return [
            item.code
            for item in search.search_railways(
                self.repository.load_searchable_railways(), query=query
            )
        ]

    def validate_database(self: BundleOperations) -> None:
        """Run the packaged database checks on the fixture bundle."""
        return snapshot.validate_railway_database(self.database, expected=self.summary)

    def validate_assets(self: BundleOperations, file: str | None = None) -> None:
        """Validate the fixture database with its selected geometry asset."""
        return snapshot.validate_bundled_railway_assets(
            self.database,
            geojson_path=self.folder / (file or "lignes-par-type.geojson"),
            expected=self.summary,
        )


def main() -> None:
    """Respond to one JSON parity request on the standard streams."""
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    request = json.load(sys.stdin, object_hook=_decode_number)
    folder = Path(request["bundle"])
    database = folder / "railway_reference.sqlite"
    summary = _summary(request.get("summary"))
    with reference.RailwayReferenceRepository(database) as repository:
        bundle = BundleOperations(
            folder, database=database, summary=summary, repository=repository
        )
        operations = _OPERATIONS | bundle.bindings()
        results = [_run_case(case, operations=operations) for case in request["cases"]]
    json.dump(
        {"operations": sorted(operations), "results": results},
        fp=sys.stdout,
        allow_nan=False,
    )


def _decode_number(value: dict[str, object]) -> dict[str, object] | float:
    """Recover negative zero, which JSON parsing would otherwise lose."""
    return -0.0 if value == {"$number": "-0"} else value


def _summary(expected: dict[str, int] | None) -> snapshot.SnapshotSummary:
    """Let fixtures supply their own row counts for small reference databases."""
    if expected is None:
        return snapshot.EXPECTED_RAILWAY_SNAPSHOT
    return snapshot.SnapshotSummary(
        **{_snake(key): value for key, value in expected.items()}
    )


def _run_case(
    case: dict[str, object], operations: Mapping[str, Callable[..., object]]
) -> dict[str, object]:
    """Record the result or the failure category compared across languages."""
    operation = case["operation"]
    try:
        return {"value": _numbers(operations[operation](*case["args"]))}
    except snapshot.AssetValidationError as error:
        return {"error": error.asset}
    except sqlite3.Error:
        return {"error": "database"}
    except ValueError:
        return {"error": "database" if operation == "validate_database" else "invalid"}


if __name__ == "__main__":
    main()
