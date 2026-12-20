import { isCanonicalRailwayLineCode } from "../domain/line-code.ts";
import {
  isFiniteNumberInRange,
  isNonEmptyString,
  isPositiveInteger,
} from "../value-validation.ts";

/** Name the failing source field when a padded line code is required. */
export function requireCanonicalLineCode(
  value: unknown,
  context: string,
): string {
  if (!isCanonicalRailwayLineCode(value)) {
    throw new Error(`${context} must contain exactly six digits`);
  }

  return value;
}

/** Report the missing source text with its field context. */
export function requireNonEmptyString(value: unknown, context: string): string {
  if (!isNonEmptyString(value)) {
    throw new Error(`${context} must be a non-empty string`);
  }

  return value;
}

/** Require a one-based value at the source decoding boundary. */
export function requirePositiveInteger(
  value: unknown,
  context: string,
): number {
  if (!isPositiveInteger(value)) {
    throw new Error(`${context} must be a positive integer`);
  }

  return value;
}

/** Reject source coordinates outside the permitted geographic range. */
export function requireCoordinate(
  value: unknown,
  minimum: number,
  maximum: number,
  context: string,
): number {
  if (!isFiniteNumberInRange(value, minimum, maximum)) {
    throw new Error(`${context} is outside its geographic range`);
  }

  return value;
}
