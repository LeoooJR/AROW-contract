import { normalizeLongitude } from "./angle.ts";

export type GeographicBounds = readonly [
  west: number,
  south: number,
  east: number,
  north: number,
];

/** Normalize wrapped map bounds while retaining full-world coverage. */
export function normalizedViewportBounds(
  bounds: GeographicBounds,
): GeographicBounds | undefined {
  if (!hasValidViewportBounds(bounds)) return undefined;
  const [west, south, east, north] = bounds;
  if (Math.abs(east - west) >= 360) return [-180, south, 180, north];
  return [normalizeLongitude(west), south, normalizeLongitude(east), north];
}

/** Reject invalid latitudes and non-finite viewport coordinates before a map query. */
export function hasValidViewportBounds(bounds: GeographicBounds): boolean {
  const [, south, , north] = bounds;
  return (
    bounds.every(Number.isFinite) &&
    south <= north &&
    south >= -90 &&
    north <= 90
  );
}
