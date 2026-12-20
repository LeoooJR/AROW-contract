import { isLatitude, isLongitude } from "./value-validation.ts";

export interface GeographicCoordinates {
  readonly latitude: number;
  readonly longitude: number;
}

export interface GeographicCoordinatesWithHeading extends GeographicCoordinates {
  readonly heading: number | null;
}

/** Copy validated coordinates into an immutable value for railway and location features. */
export function createGeographicCoordinates(
  coordinates: GeographicCoordinates,
  context: string = "Geographic coordinates",
): GeographicCoordinates {
  const { latitude, longitude } = coordinates;
  if (!isLatitude(latitude) || !isLongitude(longitude)) {
    throw new Error(`${context} are invalid`);
  }
  return Object.freeze({ latitude, longitude });
}
