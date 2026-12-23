import type { GeographicCoordinates } from "../geographic-coordinates.ts";

/** Apply the shared display precision and append the hemisphere abbreviation. */
export function formatCoordinate(
  value: number,
  positiveHemisphere: string,
  negativeHemisphere: string,
): string {
  const hemisphere = value >= 0 ? positiveHemisphere : negativeHemisphere;
  return `${Math.abs(value).toFixed(5)} ${hemisphere}`;
}

/** Build the two-part coordinate label shown by the apps. */
export function formatGeographicCoordinates(
  coordinates: GeographicCoordinates,
  westHemisphere: "O" | "W",
): string {
  return [
    formatCoordinate(coordinates.latitude, "N", "S"),
    formatCoordinate(coordinates.longitude, "E", westHemisphere),
  ].join(" · ");
}

/** Add the French accuracy label to a detected location. */
export function formatLocationDescriptor(
  position: GeographicCoordinates & { readonly accuracy: number | null },
): string {
  const accuracy =
    position.accuracy === null
      ? "précision indisponible"
      : `précision ${Math.max(0, Math.round(position.accuracy))} m`;
  return `${formatGeographicCoordinates(position, "O")} · ${accuracy}`;
}
