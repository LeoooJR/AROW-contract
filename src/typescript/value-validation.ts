/** Recognize objects suitable for field-by-field decoding at a data boundary. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Narrow raw input before applying string-specific validation. */
export function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** Reject strings composed solely of ECMAScript whitespace. */
export function isNonEmptyString(value: unknown): value is string {
  return isString(value) && value.trim().length > 0;
}

/** Recognize values that can represent an exact JavaScript integer. */
export function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

/** Validate non-negative counts and positions shared with Python. */
export function isUnsignedInteger(value: unknown): value is number {
  return isInteger(value) && value >= 0;
}

/** Validate one-based ranks, ordinals and counts shared with Python. */
export function isPositiveInteger(value: unknown): value is number {
  return isInteger(value) && value > 0;
}

/** Validate a numeric field against inclusive bounds without coercion. */
export function isFiniteNumberInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= minimum &&
    value <= maximum
  );
}

/** Validate the north–south component of a geographic position. */
export function isLatitude(value: unknown): value is number {
  return isFiniteNumberInRange(value, -90, 90);
}

/** Validate the east–west component of a geographic position. */
export function isLongitude(value: unknown): value is number {
  return isFiniteNumberInRange(value, -180, 180);
}
