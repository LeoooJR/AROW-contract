"""Invoke the installed Python API using the shared parity representations."""

import json
import math
import re
import sqlite3
import sys
from dataclasses import fields, is_dataclass
from pathlib import Path

from arow_contract import domain, geography, geometry, reference, search, snapshot, wire
from jsonschema.exceptions import ValidationError


def _camel(name):
    return re.sub(r"_([a-z])", lambda match: match[1].upper(), name)


def _snake(name):
    return re.sub(r"[A-Z]", lambda match: "_" + match[0].lower(), name)


def _value(value):
    if is_dataclass(value):
        return {
            _camel(field.name): getattr(value, field.name) for field in fields(value)
        }
    return value


def _numbers(value):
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
    return _value(value) if not is_dataclass(value) else _numbers(_value(value))


def _limit(value):
    return (
        None
        if value is None
        else domain.RailwayMilestoneRange(
            **{_snake(k): item for k, item in value.items()}
        )
    )


def _id(code, rank, position):
    return domain.MilestoneId(domain.RailwaySectionId(code, rank), position)


def _point(value):
    return value.to_geojson() if value is not None else None


def _bounds(value):
    return {"first": _point(value.first), "last": _point(value.last)}


def _neighbours(value):
    if value is None:
        return None
    return {
        "current": _point(value.current),
        "previous": _point(value.previous),
        "next": _point(value.next),
        "positionInSection": value.position_in_section,
        "total": value.total,
    }


def _section(value):
    if value is None:
        return None
    return {
        "id": value.id.value,
        "name": value.name,
        "geometry": _value(value.geometry),
        "range": _value(value.milestone_range),
    }


def _line(value):
    return {
        "code": value.code,
        "name": value.name,
        "sections": [_section(item) for item in value.sections],
    }


def _lines(values):
    return [
        domain.Railway(
            code, name, [domain.RailwaySectionInput(1, domain.GeometryAbsent())]
        )
        for code, name in values
    ]


def _wire(validator, value):
    try:
        validator(value)
    except ValidationError:
        return False
    return True


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    request = json.load(
        sys.stdin,
        object_hook=lambda value: -0.0 if value == {"$number": "-0"} else value,
    )
    folder = Path(request["bundle"])
    database = folder / "railway_reference.sqlite"
    expected = request.get("summary")
    summary = (
        snapshot.EXPECTED_RAILWAY_SNAPSHOT
        if expected is None
        else snapshot.SnapshotSummary(
            **{_snake(key): value for key, value in expected.items()}
        )
    )
    with reference.RailwayReferenceRepository(database) as repo:
        operations = {
            "line_code": domain.canonical_railway_line_code,
            "is_line_code": domain.is_canonical_railway_line_code,
            "section_id": lambda *args: domain.RailwaySectionId(*args).value,
            "section_rank": domain.is_railway_section_rank,
            "milestone_id": lambda *args: _id(*args).value,
            "valid_position": domain.is_kilometric_position,
            "parse_pk": domain.parse_milestone_label,
            "parse_input_label": domain.parse_milestone_input_label,
            "label_matches": domain.is_milestone_label_for_position,
            "paste_pk": domain.parse_pasted_milestone,
            "sanitize": domain.sanitize_milestone_part,
            "validate_pk": lambda limits, *args: domain.validate_milestone_input(
                _limit(limits), *args
            ),
            "step_pk": lambda limits, value, direction: domain.step_milestone_kilometer(
                _limit(limits), domain.MilestoneInput(**value), direction
            ),
            "degrees": geography.normalize_degrees,
            "longitude": geography.normalize_longitude,
            "viewport": geography.normalized_viewport_bounds,
            "valid_viewport": geography.has_valid_viewport_bounds,
            "coordinates": lambda value: domain.GeographicCoordinates(**value),
            "position_issue": geography.geojson_position_issue,
            "coordinates_from_position": geography.geographic_coordinates_from_position,
            "format_coordinate": geography.format_coordinate,
            "format_coordinates": lambda value, west: (
                geography.format_geographic_coordinates(
                    domain.GeographicCoordinates(**value), west
                )
            ),
            "format_location": lambda value: geography.format_location_descriptor(
                domain.GeographicCoordinates(value["latitude"], value["longitude"]),
                value["accuracy"],
            ),
            "visibility_class": reference.milestone_visibility_class_for_position,
            "is_visibility_class": reference.is_milestone_visibility_class,
            "display_classes": lambda: reference.MILESTONE_DISPLAY_CLASSES,
            "endpoints": domain.are_valid_recorded_section_endpoints,
            "point_row": reference.decode_kilometric_point_database_row,
            "section_row": reference.decode_railway_section_database_row,
            "map_point": lambda *args: _point(
                reference.milestone_from_database_row(*args)
            ),
            "map_bounds": lambda rows: _bounds(
                reference.milestone_rows_to_bounds(rows)
            ),
            "map_neighbours": lambda *args: _neighbours(
                reference.milestone_rows_to_neighbours(*args)
            ),
            "map_catalogue": lambda rows: [
                _line(value)
                for value in reference.searchable_section_rows_to_railways(rows)
            ],
            "decode_milestone": lambda feature: _point(
                geometry.milestone_from_feature(feature)
            ),
            "decode_section": lambda feature: _section(
                geometry.railway_from_feature(feature)
            ),
            "encode_milestone": lambda identity, coords, label: _point(
                domain.Milestone(
                    _id(*identity), domain.GeographicCoordinates(**coords), label
                )
            ),
            "normalize_geojson": geometry.normalize_railway_geojson,
            "parse_geojson": geometry.parse_railway_sections,
            "normalize_text": search.normalize_search_text,
            "query_ready": search.is_railway_query_ready,
            "sort_name": lambda lines: [
                item.code for item in search.sort_railways_by_name(_lines(lines))
            ],
            "sort_code": lambda lines: [
                item.code for item in search.sort_railways_by_code(_lines(lines))
            ],
            "search": lambda lines, query, limit=20: [
                item.code
                for item in search.search_railways(_lines(lines), query, limit)
            ],
            "find_milestone": lambda *args: _point(repo.find_milestone(_id(*args))),
            "find_bounds": lambda *args: _bounds(
                repo.find_railway_milestone_bounds(domain.RailwaySectionId(*args))
            ),
            "find_neighbours": lambda *args: _neighbours(
                repo.find_milestone_neighbours(_id(*args))
            ),
            "find_visible": lambda *args: [
                _point(value) for value in repo.find_visible_milestones(*args)
            ],
            "load_catalogue": lambda: [
                _line(value)
                for value in search.sort_railways_by_name(
                    repo.load_searchable_railways()
                )
            ],
            "search_catalogue": lambda query: [
                item.code
                for item in search.search_railways(
                    repo.load_searchable_railways(), query
                )
            ],
            "validate_database": lambda: snapshot.validate_railway_database(
                database, summary
            ),
            "validate_assets": lambda file=None: (
                snapshot.validate_bundled_railway_assets(
                    database, folder / (file or "lignes-par-type.geojson"), summary
                )
            ),
            "railway_wire": lambda value: _wire(wire.validate_railway_record, value),
            "exchange_wire": lambda value: _wire(wire.validate_exchange_message, value),
        }
        results = []
        for case in request["cases"]:
            operation = case["operation"]
            try:
                results.append(
                    {"value": _numbers(operations[operation](*case["args"]))}
                )
            except snapshot.AssetValidationError as error:
                results.append({"error": error.asset})
            except sqlite3.Error:
                results.append({"error": "database"})
            except ValueError:
                results.append(
                    {
                        "error": "database"
                        if operation == "validate_database"
                        else "invalid"
                    }
                )
    json.dump(
        {"operations": sorted(operations), "results": results},
        sys.stdout,
        allow_nan=False,
    )


if __name__ == "__main__":
    main()
