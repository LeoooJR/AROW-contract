"""Offline validation of a SQLite and GeoJSON reference pair."""

import dataclasses
import json
import sqlite3
from collections.abc import Sequence
from pathlib import Path
from typing import Never

from . import geometry, reference
from .domain import RailwaySectionId
from .geometry import RailwaySectionWithGeometry
from .reference import _read_only_database


@dataclasses.dataclass(frozen=True)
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
        field: reference._DEFINITIONS["snapshot"][
            f"{field.split('_')[0]}{''.join(word.title() for word in field.split('_')[1:])}"
        ]
        for field in SnapshotSummary.__annotations__
    }
)


class AssetValidationError(ValueError):
    """The named offline asset failed validation."""

    def __init__(self: "AssetValidationError", asset: str, cause: Exception) -> None:
        """Identify the invalid bundle asset while retaining the validator's explanation."""
        self.asset = asset
        super().__init__(f"Railway {asset} asset is missing or invalid. {cause}")


def _require_no_row(db: sqlite3.Connection, query: str, issue: str) -> None:
    """Fail an invariant check when its SQL identifies an offending row."""
    if db.execute(reference._SQL[query]).fetchone() is not None:
        raise ValueError(f"Generated database {issue}")


def _validate_point_display(db: sqlite3.Connection) -> None:
    """Verify the visibility values and covering index used by viewport queries."""
    _require_no_row(
        db,
        query="FIND_INVALID_POINT_VISIBILITY",
        issue="contains an invalid point visibility class",
    )
    columns = db.execute(reference._SQL["POINT_DISPLAY_INDEX_INFO"]).fetchall()
    expected = reference._DEFINITIONS["pointIndexColumns"]
    index = next(
        (
            row
            for row in db.execute(reference._SQL["POINT_DISPLAY_INDEX_LIST"])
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
    """Ignore formatting differences when checking the SQLite schema."""
    return " ".join(sql.split()).removesuffix(";")


def _validate_endpoints(db: sqlite3.Connection) -> None:
    """Check both deferred constraints and the stored section endpoint values."""
    for name, ddl in reference._DEFINITIONS["tableSql"].items():
        row = db.execute(reference._SQL["SELECT_TABLE_DDL"], (name,)).fetchone()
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
        query="FIND_INVALID_RECORDED_ENDPOINTS",
        issue="contains invalid recorded section endpoints",
    )


def _validate_geometry(
    db: sqlite3.Connection, sections: Sequence[RailwaySectionWithGeometry]
) -> None:
    """Ensure each GeoJSON section has exactly one matching database entry."""
    geometries = {
        RailwaySectionId(item["code"], section_rank=item["rank"]).value: item
        for item in sections
    }
    for row in db.execute(reference._SQL["SELECT_GEOMETRIC_SECTIONS"]):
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
    """Check integrity, schema and row counts before accepting an offline database."""
    with _read_only_database(database_path) as db:
        if (
            db.execute(reference._SQL["CHECK_SCHEMA_VERSION"]).fetchone()[
                "user_version"
            ]
            != reference.DATABASE_SCHEMA_VERSION
        ):
            raise ValueError(
                f"Generated database schema version must be {reference.DATABASE_SCHEMA_VERSION}"
            )
        if (
            db.execute(reference._SQL["CHECK_DATABASE_INTEGRITY"]).fetchone()[
                "integrity_check"
            ]
            != "ok"
        ):
            raise ValueError("Generated database failed its integrity check")
        _require_no_row(
            db, query="CHECK_FOREIGN_KEYS", issue="contains an invalid foreign key"
        )
        _require_no_row(
            db,
            query="FIND_CONFLICTING_LINE_NAMES",
            issue="contains conflicting railway line names",
        )
        _require_no_row(
            db,
            query="FIND_INVALID_SECTION_COUNT",
            issue="contains an invalid section milestone count",
        )
        _require_no_row(
            db,
            query="FIND_INVALID_MILESTONE_ORDINAL",
            issue="contains an invalid milestone section position",
        )
        _validate_point_display(db)
        _validate_endpoints(db)
        counts = db.execute(reference._SQL["SELECT_DATABASE_COUNTS"]).fetchone()
        if any(value != getattr(expected, field) for field, value in counts.items()):
            raise ValueError("Generated database row counts do not match their sources")
        if geometry_sections is not None:
            _validate_geometry(db, sections=geometry_sections)


def _invalid_constant(value: str) -> Never:
    """Reject non-JSON numeric tokens even though Python's JSON parser accepts them by default."""
    raise ValueError(f"Invalid JSON constant {value}")


def validate_bundled_railway_assets(
    database_path: str | Path,
    geojson_path: str | Path,
    expected: SnapshotSummary = EXPECTED_RAILWAY_SNAPSHOT,
) -> None:
    """Attribute validation errors to the geometry or database member of the bundle."""
    try:
        sections = geometry.parse_railway_sections(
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
        raise AssetValidationError("GeoJSON", cause=error) from error
    try:
        validate_railway_database(
            database_path, expected=expected, geometry_sections=sections
        )
    except (OSError, sqlite3.Error, ValueError) as error:
        raise AssetValidationError("SQLite", cause=error) from error


def validate_reference_bundle(path: str | Path) -> None:
    """Validate the canonical files at a supplied reference directory."""
    directory = Path(path)
    validate_bundled_railway_assets(
        directory / "railway_reference.sqlite",
        geojson_path=directory / "lignes-par-type.geojson",
    )
