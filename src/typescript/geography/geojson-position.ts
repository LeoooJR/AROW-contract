import { isLatitude, isLongitude } from "../value-validation.ts";
import type { GeographicCoordinates } from "../geographic-coordinates.ts";

export type GeoJsonPosition =
  | readonly [longitude: number, latitude: number]
  | readonly [longitude: number, latitude: number, altitude: number];

/** Identify the invalid component so GeoJSON validation can report a precise error. */
export function geoJsonPositionIssue(
  value: unknown,
): "position" | "longitude" | "latitude" | "altitude" | undefined {
  if (!Array.isArray(value) || (value.length !== 2 && value.length !== 3)) {
    return "position";
  }
  if (!isLongitude(value[0])) return "longitude";
  if (!isLatitude(value[1])) return "latitude";
  if (value.length === 3 && !Number.isFinite(value[2])) return "altitude";
  return undefined;
}

/** Recognize positions that can be used as GeoJSON coordinates. */
function isGeoJsonPosition(value: unknown): value is GeoJsonPosition {
  return geoJsonPositionIssue(value) === undefined;
}

/** Convert GeoJSON's longitude-first position to named geographic coordinates. */
export function geographicCoordinatesFromPosition(
  position: unknown,
): GeographicCoordinates | undefined {
  if (!isGeoJsonPosition(position)) return undefined;
  const [longitude, latitude] = position;
  return { latitude, longitude };
}
