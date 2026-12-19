"""Geographic helpers and coordinate formatting shared with Mobile."""

import math
from decimal import ROUND_HALF_UP, Decimal, localcontext
from typing import Literal

from .domain import GeographicCoordinates, is_finite_number, is_latitude, is_longitude

type GeographicBounds = tuple[float, float, float, float]


def normalize_degrees(degrees: float) -> float:
    return (
        ((math.fmod(degrees, 360) + 360) % 360) if math.isfinite(degrees) else math.nan
    )


def normalize_longitude(longitude: float) -> float:
    return (
        longitude
        if -180 <= longitude <= 180
        else normalize_degrees(longitude + 180) - 180
    )


def has_valid_viewport_bounds(bounds: GeographicBounds) -> bool:
    _, south, _, north = bounds
    return all(map(is_finite_number, bounds)) and -90 <= south <= north <= 90


def normalized_viewport_bounds(bounds: GeographicBounds) -> GeographicBounds | None:
    if not has_valid_viewport_bounds(bounds):
        return None
    west, south, east, north = bounds
    if abs(east - west) >= 360:
        return (-180, south, 180, north)
    return (normalize_longitude(west), south, normalize_longitude(east), north)


def geojson_position_issue(
    value: object,
) -> Literal["position", "longitude", "latitude", "altitude"] | None:
    if not isinstance(value, (list, tuple)) or len(value) not in (2, 3):
        return "position"
    if not is_longitude(value[0]):
        return "longitude"
    if not is_latitude(value[1]):
        return "latitude"
    if len(value) == 3 and not is_finite_number(value[2]):
        return "altitude"
    return None


def geographic_coordinates_from_position(value: object) -> GeographicCoordinates | None:
    if geojson_position_issue(value) is not None:
        return None
    return GeographicCoordinates(value[1], value[0])


def format_coordinate(value: float, positive: str, negative: str) -> str:
    hemisphere = positive if value >= 0 else negative
    # Match Number.toFixed on the actual binary64 value, including exact ties.
    magnitude = abs(float(value))
    if not math.isfinite(magnitude):
        formatted = "NaN" if math.isnan(magnitude) else "Infinity"
    elif magnitude >= 1e21:
        formatted = str(magnitude)
    else:
        with localcontext() as context:
            context.prec = 30
            formatted = str(
                Decimal.from_float(magnitude).quantize(
                    Decimal("0.00001"), rounding=ROUND_HALF_UP
                )
            )
    return f"{formatted} {hemisphere}"


def format_geographic_coordinates(
    coordinates: GeographicCoordinates, west: Literal["O", "W"]
) -> str:
    return " · ".join(
        [
            format_coordinate(coordinates.latitude, "N", "S"),
            format_coordinate(coordinates.longitude, "E", west),
        ]
    )


def format_location_descriptor(
    coordinates: GeographicCoordinates, accuracy: float | None
) -> str:
    if accuracy is None:
        description = "précision indisponible"
    else:
        if math.isnan(accuracy):
            metres = "NaN"
        elif accuracy == math.inf:
            metres = "Infinity"
        else:
            whole = math.floor(accuracy) if accuracy > 0 else 0
            metres = str(whole + (accuracy - whole >= 0.5))
        description = f"précision {metres} m"
    return f"{format_geographic_coordinates(coordinates, 'O')} · {description}"
