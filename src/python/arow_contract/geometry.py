"""Decode rendered railway features and validate canonical GeoJSON assets."""

from collections.abc import Iterator, Mapping
from typing import TypedDict

from . import domain, geography
from .domain import (
    GeometryPresent,
    Milestone,
    MilestoneId,
    Railway,
    RailwaySection,
    RailwaySectionId,
    RailwaySectionInput,
)

_PROPERTIES = ("type_ligne", "idgaia", "code_ligne", "lib_ligne", "rg_troncon")
_REMOVED = frozenset(
    {
        "pkd",
        "pkf",
        "x_d_l93",
        "y_d_l93",
        "x_f_l93",
        "y_f_l93",
        "x_d_wgs84",
        "y_d_wgs84",
        "x_f_wgs84",
        "y_f_wgs84",
        "c_geo_d",
        "c_geo_f",
        "geo_point_2d",
    }
)


class RailwaySectionWithGeometry(TypedDict):
    code: str
    rank: int
    name: str
    gaiaId: str
    railwayType: str
    hasGeometry: int


def milestone_from_feature(feature: Mapping) -> Milestone | None:
    """Recover an exact milestone identity and position from a rendered map point."""
    geometry, props = feature.get("geometry"), feature.get("properties")
    if (
        not isinstance(geometry, Mapping)
        or geometry.get("type") != "Point"
        or not isinstance(props, Mapping)
    ):
        return None
    code, rank, position, label = (
        props.get(key) for key in ("lineCode", "sectionRank", "positionMeters", "label")
    )
    if not (
        domain.is_canonical_railway_line_code(code)
        and domain.is_positive_integer(rank)
        and domain.is_milestone_label_for_position(label, position=position)
    ):
        return None
    coordinates = geography.geographic_coordinates_from_position(
        geometry.get("coordinates")
    )
    if coordinates is None:
        return None
    identity = MilestoneId(
        RailwaySectionId(code, section_rank=rank), position_meters=position
    )
    return (
        Milestone(identity, coordinates=coordinates, label=label)
        if feature.get("id") == identity.value
        else None
    )


def railway_from_feature(feature: Mapping) -> RailwaySection | None:
    """Recover the selected railway section from its rendered line feature."""
    geometry, props = feature.get("geometry"), feature.get("properties")
    if (
        not isinstance(geometry, Mapping)
        or geometry.get("type") not in ("LineString", "MultiLineString")
        or not isinstance(props, Mapping)
    ):
        return None
    code, rank = props.get("code_ligne"), props.get("rg_troncon")
    if not domain.is_canonical_railway_line_code(
        code
    ) or not domain.is_positive_integer(rank):
        return None
    if not all(
        domain.is_non_empty_string(props.get(key))
        for key in ("lib_ligne", "idgaia", "type_ligne")
    ):
        return None
    railway = Railway(
        code,
        name=props["lib_ligne"],
        sections=[
            RailwaySectionInput(
                rank,
                geometry=GeometryPresent(
                    props["idgaia"], railway_type=props["type_ligne"]
                ),
            ),
        ],
    )
    section = railway.sections[0]
    return section if section.id.value == feature.get("id") else None


def _check_line(positions: object, context: str) -> None:
    """Require enough positions for a line and report the first invalid coordinate."""
    if not isinstance(positions, list) or len(positions) < 2:
        raise ValueError(f"{context} must contain at least two positions")
    for index, position in enumerate(positions):
        issue = geography.geojson_position_issue(position)
        if issue == "position":
            raise ValueError(f"{context}[{index}] must be a GeoJSON position")
        if issue in ("longitude", "latitude"):
            raise ValueError(
                f"{context}[{index}] {issue} is outside its geographic range"
            )
        if issue == "altitude":
            raise ValueError(f"{context}[{index}] altitude must be finite")


def _check_geometry(geometry: object, context: str) -> None:
    """Validate the supported line geometries before publishing them."""
    if not isinstance(geometry, Mapping):
        raise ValueError(f"{context} must contain a geometry")
    kind, coordinates = geometry.get("type"), geometry.get("coordinates")
    if kind == "LineString":
        _check_line(coordinates, context=f"{context} coordinates")
    elif kind == "MultiLineString":
        if not isinstance(coordinates, list) or not coordinates:
            raise ValueError(f"{context} must contain line coordinates")
        for index, line in enumerate(coordinates):
            _check_line(line, context=f"{context} coordinates[{index}]")
    else:
        raise ValueError(f"{context} must be a LineString or MultiLineString")


def _decode(
    value: object, source: bool
) -> Iterator[tuple[str, Mapping, RailwaySectionWithGeometry]]:
    """Yield validated sections alongside their original features for optional normalization."""
    if not isinstance(value, Mapping) or value.get("type") != "FeatureCollection":
        raise ValueError("Railway GeoJSON must be a FeatureCollection")
    features = value.get("features")
    if not isinstance(features, list):
        raise ValueError("Railway GeoJSON features must be an array")
    identities = set()
    for index, feature in enumerate(features):
        context = f"Railway feature {index}"
        if (
            not isinstance(feature, Mapping)
            or feature.get("type") != "Feature"
            or not isinstance(feature.get("properties"), Mapping)
        ):
            raise ValueError(f"{context} must be a GeoJSON feature with properties")
        geometry, props = feature.get("geometry"), feature["properties"]
        _check_geometry(geometry, context=context)
        code, rank = props.get("code_ligne"), props.get("rg_troncon")
        if not domain.is_canonical_railway_line_code(code):
            raise ValueError(f"{context} code_ligne must contain exactly six digits")
        if not domain.is_positive_integer(rank):
            raise ValueError(f"{context} rg_troncon must be a positive integer")
        identity = RailwaySectionId(code, section_rank=rank).value
        if feature.get("id") != identity and (not source or "id" in feature):
            error = (
                "contains an invalid existing id"
                if source
                else f"id must be {identity}"
            )
            raise ValueError(f"{context} {error}")
        for key in props:
            if key not in _PROPERTIES and (not source or key not in _REMOVED):
                raise ValueError(f"{context} contains unexpected property {key}")
        for key in ("idgaia", "lib_ligne", "type_ligne"):
            if not domain.is_non_empty_string(props.get(key)):
                raise ValueError(f"{context} {key} must be a non-empty string")
        if identity in identities:
            raise ValueError(f"Duplicate railway section {identity}")
        identities.add(identity)
        yield (
            identity,
            geometry,
            {
                "code": code,
                "rank": rank,
                "gaiaId": props["idgaia"],
                "name": props["lib_ligne"],
                "railwayType": props["type_ligne"],
                "hasGeometry": 1,
            },
        )


def parse_railway_sections(value: object) -> list[RailwaySectionWithGeometry]:
    """Extract the metadata used to check the SQLite snapshot against GeoJSON."""
    return [section for _, _, section in _decode(value, source=False)]


def normalize_railway_geojson(value: object) -> dict:
    """Publish canonical line features and drop the upstream fields superseded by geometry."""
    features, sections = [], []
    for identity, geometry, section in _decode(value, source=True):
        sections.append(section)
        features.append(
            {
                "type": "Feature",
                "geometry": geometry,
                "properties": dict(
                    zip(
                        _PROPERTIES,
                        (
                            section["railwayType"],
                            section["gaiaId"],
                            section["code"],
                            section["name"],
                            section["rank"],
                        ),
                    )
                ),
                "id": identity,
            }
        )
    return {
        "geojson": {"type": "FeatureCollection", "features": features},
        "sections": sections,
    }
