"""Offline validation of a SQLite and GeoJSON reference pair."""

import json
import sqlite3
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

from .domain import RailwaySectionId
from .geometry import RailwaySectionWithGeometry, parse_railway_sections
from .reference import _DEFINITIONS, _SQL, DATABASE_SCHEMA_VERSION, _read_only_database


@dataclass(frozen=True)
class SnapshotSummary:
    duplicate_milestone_count: int
    fallback_section_count: int
    geometry_count: int
    geometry_without_milestone_count: int
    milestone_count: int
    railway_section_count: int
    skipped_milestone_count: int


EXPECTED_RAILWAY_SNAPSHOT = SnapshotSummary(
    **{
        field: _DEFINITIONS["snapshot"][
            field.split("_")[0] + "".join(word.title() for word in field.split("_")[1:])
        ]
        for field in SnapshotSummary.__annotations__
    }
)


class AssetValidationError(ValueError):
    """The named offline asset failed validation."""

    def __init__(self, asset: str, cause: Exception):
        self.asset = asset
        super().__init__(f"Railway {asset} asset is missing or invalid. {cause}")


def _require_no_row(db: sqlite3.Connection, query: str, issue: str) -> None:
    if db.execute(_SQL[query]).fetchone() is not None:
        raise ValueError(f"Generated database {issue}")


def _validate_point_display(db: sqlite3.Connection) -> None:
    _require_no_row(
        db,
        "FIND_INVALID_POINT_VISIBILITY",
        "contains an invalid point visibility class",
    )
    columns = db.execute(_SQL["POINT_DISPLAY_INDEX_INFO"]).fetchall()
    expected = _DEFINITIONS["pointIndexColumns"]
    index = next(
        (
            row
            for row in db.execute(_SQL["POINT_DISPLAY_INDEX_LIST"])
            if row["name"] == "kilometric_points_display_idx"
        ),
        None,
    )
    if (
        index is None
        or index["unique"] != 0
        or index["partial"] != 0
        or len(columns) != len(expected)
        or any(
            row["name"] != name
            or row["desc"] != 0
            or row["coll"] != "BINARY"
            or row["key"] != (i < 3)
            for i, (row, name) in enumerate(zip(columns, expected))
        )
    ):
        raise ValueError(
            "Generated database has a missing or invalid point display index"
        )


def _normalize_ddl(sql: str) -> str:
    return " ".join(sql.split()).removesuffix(";")


def _validate_endpoints(db: sqlite3.Connection) -> None:
    for name, ddl in _DEFINITIONS["tableSql"].items():
        row = db.execute(_SQL["SELECT_TABLE_DDL"], (name,)).fetchone()
        if (
            row is None
            or not isinstance(row["sql"], str)
            or _normalize_ddl(row["sql"]) != _normalize_ddl(ddl)
        ):
            raise ValueError(
                "Generated database has a missing or invalid section endpoint schema"
            )
    _require_no_row(
        db,
        "FIND_INVALID_RECORDED_ENDPOINTS",
        "contains invalid recorded section endpoints",
    )


def _validate_geometry(
    db: sqlite3.Connection, sections: Sequence[RailwaySectionWithGeometry]
) -> None:
    geometries = {
        RailwaySectionId(item["code"], item["rank"]).value: item for item in sections
    }
    for row in db.execute(_SQL["SELECT_GEOMETRIC_SECTIONS"]):
        identity = f"{row['code_ligne']}:{row['rg_troncon']}"
        section = geometries.pop(identity, None)
        if section is None or (
            section["gaiaId"],
            section["name"],
            section["railwayType"],
        ) != (row["idgaia"], row["lib_ligne"], row["type_ligne"]):
            raise ValueError(
                f"GeoJSON and SQLite disagree for railway section {identity}"
            )
    if geometries:
        raise ValueError(
            "GeoJSON contains railway sections with no matching SQLite geometry"
        )


def validate_railway_database(
    database_path: str | Path,
    expected: SnapshotSummary = EXPECTED_RAILWAY_SNAPSHOT,
    geometry_sections: Sequence[RailwaySectionWithGeometry] | None = None,
) -> None:
    with _read_only_database(database_path) as db:
        if (
            db.execute(_SQL["CHECK_SCHEMA_VERSION"]).fetchone()["user_version"]
            != DATABASE_SCHEMA_VERSION
        ):
            raise ValueError(
                f"Generated database schema version must be {DATABASE_SCHEMA_VERSION}"
            )
        if (
            db.execute(_SQL["CHECK_DATABASE_INTEGRITY"]).fetchone()["integrity_check"]
            != "ok"
        ):
            raise ValueError("Generated database failed its integrity check")
        _require_no_row(db, "CHECK_FOREIGN_KEYS", "contains an invalid foreign key")
        _require_no_row(
            db, "FIND_CONFLICTING_LINE_NAMES", "contains conflicting railway line names"
        )
        _require_no_row(
            db,
            "FIND_INVALID_SECTION_COUNT",
            "contains an invalid section milestone count",
        )
        _require_no_row(
            db,
            "FIND_INVALID_MILESTONE_ORDINAL",
            "contains an invalid milestone section position",
        )
        _validate_point_display(db)
        _validate_endpoints(db)
        counts = db.execute(_SQL["SELECT_DATABASE_COUNTS"]).fetchone()
        if any(value != getattr(expected, field) for field, value in counts.items()):
            raise ValueError("Generated database row counts do not match their sources")
        if geometry_sections is not None:
            _validate_geometry(db, geometry_sections)


def _invalid_constant(value: str):
    raise ValueError(f"Invalid JSON constant {value}")


def validate_bundled_railway_assets(
    database_path: str | Path,
    geojson_path: str | Path,
    expected: SnapshotSummary = EXPECTED_RAILWAY_SNAPSHOT,
) -> None:
    try:
        sections = parse_railway_sections(
            json.loads(
                Path(geojson_path).read_text(encoding="utf-8"),
                parse_constant=_invalid_constant,
            )
        )
        if len(sections) != expected.geometry_count:
            raise ValueError(
                f"Expected {expected.geometry_count} railway features, received {len(sections)}."
            )
    except (OSError, ValueError) as error:
        raise AssetValidationError("GeoJSON", error) from error
    try:
        validate_railway_database(database_path, expected, sections)
    except (OSError, sqlite3.Error, ValueError) as error:
        raise AssetValidationError("SQLite", error) from error


def validate_reference_bundle(path: str | Path) -> None:
    directory = Path(path)
    validate_bundled_railway_assets(
        directory / "railway_reference.sqlite",
        directory / "lignes-par-type.geojson",
    )
