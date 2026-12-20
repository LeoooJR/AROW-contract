"""Shared SQLite row decoders and read-only reference queries."""

from __future__ import annotations

import contextlib
import json
import sqlite3
from collections.abc import Iterable, Iterator, Mapping, Sequence
from importlib import resources
from pathlib import Path
from types import TracebackType
from typing import Literal, TypedDict

from . import domain
from .domain import (
    GeographicCoordinates,
    GeometryAbsent,
    GeometryPresent,
    Milestone,
    MilestoneId,
    MilestoneNeighbours,
    Railway,
    RailwayMilestoneBounds,
    RailwayMilestoneRange,
    RailwaySectionId,
    RailwaySectionInput,
)
from .geography import GeographicBounds

_DEFINITIONS = json.loads(
    resources.files(__package__)
    .joinpath("data", "reference.json")
    .read_text(encoding="utf-8")
)
_SQL = _DEFINITIONS["sql"]
DATABASE_SCHEMA_VERSION: int = _DEFINITIONS["version"]["DATABASE_SCHEMA_VERSION"]
DATABASE_DATA_REVISION: int = _DEFINITIONS["version"]["DATABASE_DATA_REVISION"]
RAILWAY_REFERENCE_DATABASE_NAME: str = _DEFINITIONS["version"][
    "RAILWAY_REFERENCE_DATABASE_NAME"
]
MILESTONE_DISPLAY_CLASSES = {
    int(key): tuple(value) for key, value in _DEFINITIONS["classes"].items()
}
type VisibilityClass = Literal[0, 1, 2, 3]
_HALF_KILOMETRE_METRES = 500
_HECTOMETRE_METRES = 100


class KilometricPointRow(TypedDict):
    code_ligne: str
    rg_troncon: int
    position_m: int
    position_in_section: int
    visibility_class: VisibilityClass
    label: str
    latitude: float
    longitude: float


class RailwaySectionRow(TypedDict):
    code_ligne: str
    rg_troncon: int
    first_recorded_position_m: int | None
    last_recorded_position_m: int | None
    lib_ligne: str
    milestone_count: int
    has_geometry: Literal[0, 1]
    idgaia: str | None
    type_ligne: str | None


def is_milestone_visibility_class(value: object) -> bool:
    """Reject display classes outside the packaged map zoom policy."""
    return domain.is_unsigned_integer(value) and value <= 3


def milestone_visibility_class_for_position(position: int) -> VisibilityClass:
    """Assign denser PK groups progressively as the map zooms in."""
    if position % domain.METRES_PER_KILOMETRE == 0:
        return 0
    if position % _HALF_KILOMETRE_METRES == 0:
        return 1
    if position % _HECTOMETRE_METRES == 0:
        return 2
    return 3


def decode_kilometric_point_database_row(
    value: object, context: str
) -> KilometricPointRow:
    """Validate a SQLite point before it enters the railway domain."""
    if not isinstance(value, Mapping) or not (
        domain.is_canonical_railway_line_code(value.get("code_ligne"))
        and domain.is_positive_integer(value.get("rg_troncon"))
        and domain.is_kilometric_position(value.get("position_m"))
        and domain.is_positive_integer(value.get("position_in_section"))
        and is_milestone_visibility_class(value.get("visibility_class"))
        and domain.is_milestone_label_for_position(
            value.get("label"), position=value.get("position_m")
        )
        and domain.is_latitude(value.get("latitude"))
        and domain.is_longitude(value.get("longitude"))
    ):
        raise ValueError(f"Invalid milestone {context}")
    return {key: value[key] for key in KilometricPointRow.__annotations__}


def decode_railway_section_database_row(
    value: object, context: str
) -> RailwaySectionRow:
    """Enforce the section endpoint and geometry metadata invariants at the database boundary."""
    if not isinstance(value, Mapping) or not (
        domain.is_canonical_railway_line_code(value.get("code_ligne"))
        and domain.is_positive_integer(value.get("rg_troncon"))
        and domain.is_non_empty_string(value.get("lib_ligne"))
        and RailwaySectionRow.__annotations__.keys() <= value.keys()
        and domain.are_valid_recorded_section_endpoints(
            value["first_recorded_position_m"],
            last=value["last_recorded_position_m"],
            count=value["milestone_count"],
        )
    ):
        raise ValueError(f"Invalid railway section {context}")
    geometry, gaia, kind = value["has_geometry"], value["idgaia"], value["type_ligne"]
    valid = domain.is_unsigned_integer(geometry) and (
        (geometry == 0 and gaia is None and kind is None)
        or (
            geometry == 1
            and domain.is_non_empty_string(gaia)
            and domain.is_non_empty_string(kind)
        )
    )
    if not valid:
        raise ValueError(f"Invalid railway section {context}")
    return {key: value[key] for key in RailwaySectionRow.__annotations__}


def milestone_from_database_row(value: object, context: str) -> Milestone:
    """Build a domain point from a validated SQL result."""
    row = decode_kilometric_point_database_row(value, context=context)
    return Milestone(
        MilestoneId(
            RailwaySectionId(row["code_ligne"], section_rank=row["rg_troncon"]),
            position_meters=row["position_m"],
        ),
        coordinates=GeographicCoordinates(row["latitude"], longitude=row["longitude"]),
        label=row["label"],
    )


def milestone_rows_to_bounds(rows: Iterable[object]) -> RailwayMilestoneBounds:
    """Use the first and last query results as the section's recorded boundaries."""
    points = [
        milestone_from_database_row(row, context="section boundary") for row in rows
    ]
    return (
        RailwayMilestoneBounds(points[0], last=points[-1])
        if points
        else RailwayMilestoneBounds()
    )


def milestone_rows_to_neighbours(
    current: object,
    previous: object,
    following: object,
) -> MilestoneNeighbours | None:
    """Combine the current point's ordinal and adjacent results for section navigation."""
    if current is None:
        return None
    if not isinstance(current, Mapping) or not (
        domain.is_positive_integer(current.get("position_in_section"))
        and domain.is_positive_integer(current.get("total"))
        and current["position_in_section"] <= current["total"]
    ):
        raise ValueError("Milestone section position result is invalid")
    return MilestoneNeighbours(
        milestone_from_database_row(current, context="current milestone result"),
        position_in_section=current["position_in_section"],
        total=current["total"],
        previous=None
        if previous is None
        else milestone_from_database_row(previous, context="previous milestone result"),
        next=None
        if following is None
        else milestone_from_database_row(following, context="next milestone result"),
    )


def searchable_section_rows_to_railways(rows: Iterable[Mapping]) -> list[Railway]:
    """Assemble the catalogue in first-seen line order and require consistent line names."""
    catalog: dict[str, tuple[str, list[RailwaySectionInput]]] = {}
    for index, value in enumerate(rows):
        context = f"at row {index}"
        try:
            row = decode_railway_section_database_row(value, context=context)
            minimum, maximum = (
                row["first_recorded_position_m"],
                row["last_recorded_position_m"],
            )
            aliases = (("minimum_position_m", minimum), ("maximum_position_m", maximum))
            if (
                minimum is None
                or maximum is None
                or any(
                    key in value
                    and (
                        not domain.is_kilometric_position(value[key])
                        or value[key] != position
                    )
                    for key, position in aliases
                )
            ):
                raise ValueError("Invalid milestone range")
            limits = RailwayMilestoneRange(
                value.get("minimum_label"),
                minimum_position_meters=minimum,
                maximum_label=value.get("maximum_label"),
                maximum_position_meters=maximum,
            )
            geometry = (
                GeometryPresent(row["idgaia"], railway_type=row["type_ligne"])
                if row["has_geometry"]
                else GeometryAbsent()
            )
        except ValueError as error:
            raise ValueError(f"Invalid searchable railway section {context}") from error
        code, name = row["code_ligne"], row["lib_ligne"]
        previous_name, sections = catalog.setdefault(code, (name, []))
        if previous_name != name:
            raise ValueError(f"Conflicting names for railway line {code}")
        sections.append(
            RailwaySectionInput(
                row["rg_troncon"], geometry=geometry, milestone_range=limits
            )
        )
    return [
        Railway(code, name=name, sections=sections)
        for code, (name, sections) in catalog.items()
    ]


def _dictionary_row(
    cursor: sqlite3.Cursor, row: tuple[object, ...]
) -> dict[str, object]:
    """Use SQL projection names to decode package rows consistently."""
    return dict(zip((column[0] for column in cursor.description), row))


@contextlib.contextmanager
def _read_only_database(path: str | Path) -> Iterator[sqlite3.Connection]:
    """Open a connection scoped to the caller without creating or changing the snapshot."""
    connection = sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True)
    try:
        connection.row_factory = _dictionary_row
        yield connection
    finally:
        connection.close()


class RailwayReferenceRepository:
    """Open the caller's SQLite file read-only for a scoped group of queries."""

    def __init__(self: "RailwayReferenceRepository", path: str | Path) -> None:
        """Remember the snapshot path for the caller's next repository context."""
        self._path = path
        self._handle = None
        self._connection = None

    def __enter__(self: "RailwayReferenceRepository") -> RailwayReferenceRepository:
        """Open the snapshot once for a group of reads."""
        if self._handle is not None:
            raise RuntimeError("Railway reference repository is already open")
        handle = _read_only_database(self._path)
        self._connection = handle.__enter__()
        self._handle = handle
        return self

    def __exit__(
        self: "RailwayReferenceRepository",
        exception_type: type[BaseException] | None,
        exception: BaseException | None,
        traceback: TracebackType | None,
    ) -> bool | None:
        """Close the connection even when a lookup raises an exception."""
        handle, self._handle = self._handle, None
        self._connection = None
        return handle.__exit__(exception_type, exception, traceback)

    def _query(
        self: "RailwayReferenceRepository",
        sql: str,
        parameters: tuple[str | int | float, ...] = (),
    ) -> sqlite3.Cursor:
        """Require an open repository and bind values to a packaged query."""
        if self._connection is None:
            raise RuntimeError(
                "Open the railway reference repository with a with statement"
            )
        return self._connection.execute(sql, parameters)

    def _point_row(
        self: "RailwayReferenceRepository", query: str, identity: MilestoneId
    ) -> dict[str, object] | None:
        """Bind the three components of a milestone identity in SQL key order."""
        return self._query(
            _SQL[query],
            parameters=(
                identity.line_code,
                identity.section_rank,
                identity.position_meters,
            ),
        ).fetchone()

    def find_milestone(
        self: "RailwayReferenceRepository", identity: MilestoneId
    ) -> Milestone | None:
        """Resolve the exact section and PK selected by the caller."""
        row = self._point_row("FIND_MILESTONE_QUERY", identity=identity)
        return (
            None
            if row is None
            else milestone_from_database_row(row, context="lookup result")
        )

    def find_milestone_neighbours(
        self: "RailwayReferenceRepository", identity: MilestoneId
    ) -> MilestoneNeighbours | None:
        """Supply adjacent points and progress for navigation within a section."""
        return milestone_rows_to_neighbours(
            self._point_row("FIND_CURRENT_MILESTONE_QUERY", identity=identity),
            previous=self._point_row(
                "FIND_PREVIOUS_MILESTONE_QUERY", identity=identity
            ),
            following=self._point_row("FIND_NEXT_MILESTONE_QUERY", identity=identity),
        )

    def find_railway_milestone_bounds(
        self: "RailwayReferenceRepository", identity: RailwaySectionId
    ) -> RailwayMilestoneBounds:
        """Supply the first and last recorded points for the section's PK limits."""
        return milestone_rows_to_bounds(
            self._query(
                _SQL["FIND_RAILWAY_MILESTONE_BOUNDS_QUERY"],
                parameters=(identity.line_code, identity.section_rank),
            )
        )

    def load_searchable_railways(self: "RailwayReferenceRepository") -> list[Railway]:
        """Load sections with recorded PKs for catalogue search."""
        return searchable_section_rows_to_railways(
            self._query(_SQL["LOAD_SEARCHABLE_RAILWAYS_QUERY"])
        )

    def find_visible_milestones(
        self: "RailwayReferenceRepository",
        bounds: GeographicBounds,
        classes: Sequence[VisibilityClass],
    ) -> list[Milestone]:
        """Read the display classes in the viewport, including across the antimeridian."""
        west, south, east, north = bounds
        template = _SQL["visible"]["wrapped" if west > east else "ordinary"]
        sql = template.replace("IN ()", f"IN ({', '.join('?' for _ in classes)})")
        return [
            milestone_from_database_row(row, context="visible map point")
            for row in self._query(sql, parameters=(south, north, west, east, *classes))
        ]
