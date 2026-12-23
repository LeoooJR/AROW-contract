/** Reduce finite angles to one positive rotation for display and calculations. */
export function normalizeDegrees(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

/** Wrap coordinates outside the map's longitude interval while preserving its endpoints. */
export function normalizeLongitude(longitude: number): number {
  return longitude >= -180 && longitude <= 180
    ? longitude
    : normalizeDegrees(longitude + 180) - 180;
}
