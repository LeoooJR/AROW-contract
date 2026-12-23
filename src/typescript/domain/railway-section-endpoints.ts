import { isUnsignedInteger } from "../value-validation.ts";
import { isKilometricPosition } from "./kilometric-position.ts";

type UnknownEndpoints = readonly [first: unknown, last: unknown];
type RecordedSectionEndpoints =
  readonly [first: number, last: number] | readonly [first: null, last: null];

/** Recognize the SQL representation of a section with no recorded points. */
function areEndpointsAbsent(endpoints: UnknownEndpoints): boolean {
  const [first, last] = endpoints;
  return first === null && last === null;
}

/** Check that recorded endpoint positions form a valid range. */
function areOrderedKilometricPositions(
  endpoints: UnknownEndpoints,
): endpoints is readonly [first: number, last: number] {
  const [first, last] = endpoints;
  return (
    isKilometricPosition(first) && isKilometricPosition(last) && first <= last
  );
}

/** Enforce the SQLite endpoint invariant for empty, singleton and populated sections. */
export function areValidRecordedSectionEndpoints(
  endpoints: UnknownEndpoints,
  milestoneCount: number,
): endpoints is RecordedSectionEndpoints {
  if (!isUnsignedInteger(milestoneCount)) return false;

  if (milestoneCount === 0) return areEndpointsAbsent(endpoints);

  if (!areOrderedKilometricPositions(endpoints)) return false;

  const [first, last] = endpoints;
  if (milestoneCount === 1) return first === last;

  return true;
}
