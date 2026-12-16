"""Shared SQLite row decoders and read-only reference queries."""

import json
import sqlite3
from collections.abc import Iterable, Mapping, Sequence
from contextlib import contextmanager
from importlib.resources import files
from pathlib import Path
from typing import Literal, TypedDict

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
    are_valid_recorded_section_endpoints,
    is_canonical_railway_line_code,
    is_kilometric_position,
    is_latitude,
    is_longitude,
    is_milestone_label_for_position,
    is_non_empty_string,
    is_positive_integer,
    is_unsigned_integer,
)
from .geography import GeographicBounds

_DEFINITIONS = json.loads(
    files(__package__).joinpath("data", "reference.json").read_text(encoding="utf-8")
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
    return is_unsigned_integer(value) and value <= 3


def milestone_visibility_class_for_position(position: int) -> VisibilityClass:
    if position % 1000 == 0:
        return 0
    if position % 500 == 0:
        return 1
    if position % 100 == 0:
        return 2
    return 3


def decode_kilometric_point_database_row(
    value: object, context: str
) -> KilometricPointRow:
    if not isinstance(value, Mapping) or not (
        is_canonical_railway_line_code(value.get("code_ligne"))
        and is_positive_integer(value.get("rg_troncon"))
        and is_kilometric_position(value.get("position_m"))
        and is_positive_integer(value.get("position_in_section"))
        and is_milestone_visibility_class(value.get("visibility_class"))
        and is_milestone_label_for_position(value.get("label"), value.get("position_m"))
        and is_latitude(value.get("latitude"))
        and is_longitude(value.get("longitude"))
    ):
        raise ValueError(f"Invalid milestone {context}")
    return {key: value[key] for key in KilometricPointRow.__annotations__}


def decode_railway_section_database_row(
    value: object, context: str
) -> RailwaySectionRow:
    if not isinstance(value, Mapping) or not (
        is_canonical_railway_line_code(value.get("code_ligne"))
        and is_positive_integer(value.get("rg_troncon"))
        and is_non_empty_string(value.get("lib_ligne"))
        and RailwaySectionRow.__annotations__.keys() <= value.keys()
        and are_valid_recorded_section_endpoints(
            value["first_recorded_position_m"],
            value["last_recorded_position_m"],
            value["milestone_count"],
        )
    ):
        raise ValueError(f"Invalid railway section {context}")
    geometry, gaia, kind = value["has_geometry"], value["idgaia"], value["type_ligne"]
    valid = is_unsigned_integer(geometry) and (
        (geometry == 0 and gaia is None and kind is None)
        or (geometry == 1 and is_non_empty_string(gaia) and is_non_empty_string(kind))
    )
    if not valid:
        raise ValueError(f"Invalid railway section {context}")
    return {key: value[key] for key in RailwaySectionRow.__annotations__}


def milestone_from_database_row(value: object, context: str) -> Milestone:
    row = decode_kilometric_point_database_row(value, context)
    return Milestone(
        MilestoneId(
            RailwaySectionId(row["code_ligne"], row["rg_troncon"]), row["position_m"]
        ),
        GeographicCoordinates(row["latitude"], row["longitude"]),
        row["label"],
    )


def milestone_rows_to_bounds(rows: Iterable[object]) -> RailwayMilestoneBounds:
    points = [milestone_from_database_row(row, "section boundary") for row in rows]
    return (
        RailwayMilestoneBounds(points[0], points[-1])
        if points
        else RailwayMilestoneBounds()
    )


def milestone_rows_to_neighbours(
    current: object,
    previous: object,
    following: object,
) -> MilestoneNeighbours | None:
    if current is None:
        return None
    if not isinstance(current, Mapping) or not (
        is_positive_integer(current.get("position_in_section"))
        and is_positive_integer(current.get("total"))
        and current["position_in_section"] <= current["total"]
    ):
        raise ValueError("Milestone section position result is invalid")
    return MilestoneNeighbours(
        milestone_from_database_row(current, "current milestone result"),
        current["position_in_section"],
        current["total"],
        None
        if previous is None
        else milestone_from_database_row(previous, "previous milestone result"),
        None
        if following is None
        else milestone_from_database_row(following, "next milestone result"),
    )


def searchable_section_rows_to_railways(rows: Iterable[Mapping]) -> list[Railway]:
    catalog: dict[str, tuple[str, list[RailwaySectionInput]]] = {}
    for index, value in enumerate(rows):
        context = f"at row {index}"
        try:
            row = decode_railway_section_database_row(value, context)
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
                        not is_kilometric_position(value[key]) or value[key] != position
                    )
                    for key, position in aliases
                )
            ):
                raise ValueError("Invalid milestone range")
            limits = RailwayMilestoneRange(
                value.get("minimum_label"), minimum, value.get("maximum_label"), maximum
            )
            geometry = (
                GeometryPresent(row["idgaia"], row["type_ligne"])
                if row["has_geometry"]
                else GeometryAbsent()
            )
        except ValueError as error:
            raise ValueError(f"Invalid searchable railway section {context}") from error
        code, name = row["code_ligne"], row["lib_ligne"]
        previous_name, sections = catalog.setdefault(code, (name, []))
        if previous_name != name:
            raise ValueError(f"Conflicting names for railway line {code}")
        sections.append(RailwaySectionInput(row["rg_troncon"], geometry, limits))
    return [Railway(code, name, sections) for code, (name, sections) in catalog.items()]


def _dictionary_row(cursor: sqlite3.Cursor, row: tuple) -> dict:
    return dict(zip((column[0] for column in cursor.description), row))


@contextmanager
def _read_only_database(path: str | Path):
    connection = sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True)
    try:
        connection.row_factory = _dictionary_row
        yield connection
    finally:
        connection.close()


class RailwayReferenceRepository:
    """Open the caller's SQLite file read-only for a scoped group of queries."""

    def __init__(self, path: str | Path):
        self._path = path
        self._handle = None
        self._connection = None

    def __enter__(self):
        if self._handle is not None:
            raise RuntimeError("Railway reference repository is already open")
        handle = _read_only_database(self._path)
        self._connection = handle.__enter__()
        self._handle = handle
        return self

    def __exit__(self, *exception):
        handle, self._handle = self._handle, None
        self._connection = None
        return handle.__exit__(*exception)

    def _query(self, sql: str, *parameters):
        if self._connection is None:
            raise RuntimeError(
                "Open the railway reference repository with a with statement"
            )
        return self._connection.execute(sql, parameters)

    def _point_row(self, query: str, identity: MilestoneId):
        return self._query(
            _SQL[query],
            identity.line_code,
            identity.section_rank,
            identity.position_meters,
        ).fetchone()

    def find_milestone(self, identity: MilestoneId) -> Milestone | None:
        row = self._point_row("FIND_MILESTONE_QUERY", identity)
        return (
            None if row is None else milestone_from_database_row(row, "lookup result")
        )

    def find_milestone_neighbours(
        self, identity: MilestoneId
    ) -> MilestoneNeighbours | None:
        return milestone_rows_to_neighbours(
            self._point_row("FIND_CURRENT_MILESTONE_QUERY", identity),
            self._point_row("FIND_PREVIOUS_MILESTONE_QUERY", identity),
            self._point_row("FIND_NEXT_MILESTONE_QUERY", identity),
        )

    def find_railway_milestone_bounds(
        self, identity: RailwaySectionId
    ) -> RailwayMilestoneBounds:
        return milestone_rows_to_bounds(
            self._query(
                _SQL["FIND_RAILWAY_MILESTONE_BOUNDS_QUERY"],
                identity.line_code,
                identity.section_rank,
            )
        )

    def load_searchable_railways(self) -> list[Railway]:
        return searchable_section_rows_to_railways(
            self._query(_SQL["LOAD_SEARCHABLE_RAILWAYS_QUERY"])
        )

    def find_visible_milestones(
        self,
        bounds: GeographicBounds,
        classes: Sequence[VisibilityClass],
    ) -> list[Milestone]:
        west, south, east, north = bounds
        template = _SQL["visible"]["wrapped" if west > east else "ordinary"]
        sql = template.replace("IN ()", f"IN ({', '.join('?' for _ in classes)})")
        return [
            milestone_from_database_row(row, "visible map point")
            for row in self._query(sql, south, north, west, east, *classes)
        ]
