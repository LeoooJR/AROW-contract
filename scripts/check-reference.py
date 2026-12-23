"""Check the reference bundle from Python and optionally audit Desktop's old PKs."""

import argparse
import contextlib
import hashlib
import json
import re
import sqlite3
from pathlib import Path
from typing import Any

DATABASE = "railway_reference.sqlite"
GEOMETRY = "lignes-par-type.geojson"
REPORT = "railway_reference.import-report.json"
LEGACY_COORDINATE_TOLERANCE = 1e-10
ROOT = Path(__file__).resolve().parents[1]
NUMERICAL_PK = re.compile(r"([0-9]+)\+([0-9]{3})")


def read_json(path: Path) -> Any:
    """Decode a bundle file using its required UTF-8 encoding."""
    with path.open(encoding="utf-8") as file:
        return json.load(file)


def read_only_uri(path: Path) -> str:
    """Build the SQLite URI used for read-only inspection."""
    return f"{path.resolve().as_uri()}?mode=ro"


def require(condition: bool, message: str) -> None:
    """Stop the independent bundle check when an invariant fails."""
    if not condition:
        raise ValueError(message)


def verify_bundle(bundle: Path) -> Path:
    """Verify the bundle manifest and confirm the canonical fixture through SQLite."""
    manifest = read_json(bundle / "manifest.json")
    require(manifest["formatVersion"] == 1, message="Unsupported manifest format")
    require(
        set(manifest["sha256"]) == {DATABASE, GEOMETRY, REPORT},
        message="Unexpected bundle contents",
    )
    for name, expected in manifest["sha256"].items():
        with (bundle / name).open("rb") as file:
            require(
                hashlib.file_digest(file, "sha256").hexdigest() == expected,
                message=f"Hash mismatch for {name}",
            )

    database = bundle / DATABASE
    fixture = read_json(ROOT / "fixtures" / "railway-v1.json")
    point = fixture["milestone"]
    key = (point["line_code"], point["section_rank"], point["position_m"])
    summary = read_json(bundle / REPORT)["summary"]
    geojson = read_json(bundle / GEOMETRY)
    features = {
        feature["id"]: tuple(
            feature["properties"][field]
            for field in ("idgaia", "type_ligne", "lib_ligne")
        )
        for feature in geojson["features"]
    }

    with contextlib.closing(sqlite3.connect(read_only_uri(database), uri=True)) as db:
        require(
            db.execute("PRAGMA user_version").fetchone()[0]
            == manifest["schemaVersion"],
            message="Schema version mismatch",
        )
        require(
            db.execute("PRAGMA quick_check").fetchone() == ("ok",),
            message="SQLite quick check failed",
        )
        require(
            db.execute("PRAGMA foreign_key_check").fetchone() is None,
            message="Invalid SQLite foreign key",
        )
        section_count = db.execute("SELECT COUNT(*) FROM railway_sections").fetchone()[
            0
        ]
        point_count = db.execute("SELECT COUNT(*) FROM kilometric_points").fetchone()[0]
        require(
            section_count == summary["railwaySectionCount"],
            message="Section count mismatch",
        )
        require(
            point_count == summary["milestoneCount"], message="Milestone count mismatch"
        )
        geometry_rows = db.execute("""
            SELECT code_ligne, rg_troncon, idgaia, type_ligne, lib_ligne
            FROM railway_sections WHERE has_geometry = 1
        """)
        db_features = {
            f"{code}:{rank}": (gaia, kind, name)
            for code, rank, gaia, kind, name in geometry_rows
        }
        require(
            db_features == features and len(features) == len(geojson["features"]),
            message="Geometry and SQLite sections disagree",
        )
        actual = db.execute(
            """
            SELECT label, latitude, longitude FROM kilometric_points
            WHERE code_ligne = ? AND rg_troncon = ? AND position_m = ?
        """,
            key,
        ).fetchone()
        require(
            actual
            == (
                point["label"],
                point["coordinates"]["lat"],
                point["coordinates"]["lon"],
            ),
            message="Canonical fixture mismatch",
        )
    print(
        f"Verified {section_count} sections and {point_count} points. Found {fixture['milestone_id']} at {actual}."
    )
    return database


def audit_desktop(database: Path, legacy: Path) -> dict[str, int]:
    """Compare pre-contract point identities and coordinates with the generated database."""
    counts = dict(
        records=0,
        matched=0,
        unmapped=0,
        label_changed=0,
        coordinates_changed=0,
        non_integral_labels=0,
    )
    with (
        contextlib.closing(
            sqlite3.connect(read_only_uri(database), uri=True)
        ) as current,
        contextlib.closing(sqlite3.connect(read_only_uri(legacy), uri=True)) as old,
    ):
        for code, rank, label, old_lat, old_lon in old.execute("""
            SELECT code_ligne, rg_troncon, label, latitude, longitude
            FROM kilometric_points
        """):
            compare_legacy_point(
                current, legacy=(code, rank, label, old_lat, old_lon), counts=counts
            )
    return counts


def compare_legacy_point(
    database: sqlite3.Connection,
    legacy: tuple[int, int, str, float, float],
    counts: dict[str, int],
) -> None:
    """Record whether one legacy point kept its identity, label and coordinates."""
    code, rank, label, old_lat, old_lon = legacy
    counts["records"] += 1
    pk = NUMERICAL_PK.fullmatch(label)
    if pk is None:
        counts["unmapped"] += 1
        return
    position_m = int(pk[1]) * 1000 + int(pk[2])
    counts["non_integral_labels"] += int(position_m % 1000 != 0)
    point = database.execute(
        """
        SELECT label, latitude, longitude FROM kilometric_points
        WHERE code_ligne = ? AND rg_troncon = ? AND position_m = ?
    """,
        (f"{code:06d}", rank, position_m),
    ).fetchone()
    if point is None:
        counts["unmapped"] += 1
        return
    counts["matched"] += 1
    counts["label_changed"] += int(label != point[0])
    difference = max(abs(old_lat - point[1]), abs(old_lon - point[2]))
    counts["coordinates_changed"] += int(difference > LEGACY_COORDINATE_TOLERANCE)


def main() -> None:
    """Run the independent bundle check and the optional legacy comparison."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--legacy-desktop", type=Path)
    args = parser.parse_args()
    try:
        database = verify_bundle(args.bundle)
        if args.legacy_desktop is not None:
            print(
                json.dumps(
                    audit_desktop(database, legacy=args.legacy_desktop), indent=2
                )
            )
    except (OSError, sqlite3.Error, ValueError, KeyError) as error:
        parser.exit(1, f"Reference check failed: {error}\n")


if __name__ == "__main__":
    main()
