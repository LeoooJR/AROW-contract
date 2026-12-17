import { normalizeLongitude } from "./angle.ts";

export type GeographicBounds = readonly [
  west: number,
  south: number,
  east: number,
  north: number,
];

export function normalizedViewportBounds(
  bounds: GeographicBounds,
): GeographicBounds | undefined {
  if (!hasValidViewportBounds(bounds)) return undefined;
  const [west, south, east, north] = bounds;
  if (Math.abs(east - west) >= 360) return [-180, south, 180, north];
  return [normalizeLongitude(west), south, normalizeLongitude(east), north];
}

export function hasValidViewportBounds(bounds: GeographicBounds): boolean {
  const [, south, , north] = bounds;
  return (
    bounds.every(Number.isFinite) &&
    south <= north &&
    south >= -90 &&
    north <= 90
  );
}
