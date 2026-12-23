import {
  isLatitude,
  isLongitude,
  isNonEmptyString,
  isRecord,
  isPositiveInteger,
  isUnsignedInteger,
} from "../value-validation.ts";
import { isCanonicalRailwayLineCode } from "../domain/line-code.ts";
import {
  isKilometricPosition,
  isMilestoneLabelForPosition,
} from "../domain/kilometric-position.ts";
import { isRailwaySectionRank } from "../domain/railway-section-id.ts";
import { areValidRecordedSectionEndpoints } from "../domain/railway-section-endpoints.ts";
import {
  isMilestoneVisibilityClass,
  type MilestoneVisibilityClass,
} from "./milestone-visibility-class.ts";

export interface KilometricPointDatabaseRow {
  readonly code_ligne: string;
  readonly label: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly position_m: number;
  readonly position_in_section: number;
  readonly visibility_class: MilestoneVisibilityClass;
  readonly rg_troncon: number;
}

interface RailwaySectionDatabaseRowBase {
  readonly first_recorded_position_m: number | null;
  readonly last_recorded_position_m: number | null;
  readonly code_ligne: string;
  readonly lib_ligne: string;
  readonly milestone_count: number;
  readonly rg_troncon: number;
}

export interface RailwaySectionDatabaseRowWithGeometry extends RailwaySectionDatabaseRowBase {
  readonly has_geometry: 1;
  readonly idgaia: string;
  readonly type_ligne: string;
}

export interface RailwaySectionDatabaseRowWithoutGeometry extends RailwaySectionDatabaseRowBase {
  readonly has_geometry: 0;
  readonly idgaia: null;
  readonly type_ligne: null;
}

export type RailwaySectionDatabaseRow =
  | RailwaySectionDatabaseRowWithGeometry
  | RailwaySectionDatabaseRowWithoutGeometry;

/** Validate a SQLite point before it enters the railway domain. */
export function decodeKilometricPointDatabaseRow(
  value: unknown,
  context: string,
): KilometricPointDatabaseRow {
  if (
    !isRecord(value) ||
    !isCanonicalRailwayLineCode(value.code_ligne) ||
    !isRailwaySectionRank(value.rg_troncon) ||
    !isKilometricPosition(value.position_m) ||
    !isPositiveInteger(value.position_in_section) ||
    !isMilestoneVisibilityClass(value.visibility_class) ||
    !isNonEmptyString(value.label) ||
    !isMilestoneLabelForPosition(value.label, value.position_m) ||
    !isLatitude(value.latitude) ||
    !isLongitude(value.longitude)
  ) {
    throw new Error(`Invalid milestone ${context}`);
  }

  return Object.freeze({
    code_ligne: value.code_ligne,
    label: value.label,
    latitude: value.latitude,
    longitude: value.longitude,
    position_m: value.position_m,
    position_in_section: value.position_in_section,
    visibility_class: value.visibility_class,
    rg_troncon: value.rg_troncon,
  });
}

/** Enforce the section endpoint and geometry metadata invariants at the database boundary. */
export function decodeRailwaySectionDatabaseRow(
  value: unknown,
  context: string,
): RailwaySectionDatabaseRow {
  if (
    !isRecord(value) ||
    !isCanonicalRailwayLineCode(value.code_ligne) ||
    !isNonEmptyString(value.lib_ligne) ||
    !isUnsignedInteger(value.milestone_count) ||
    !isRailwaySectionRank(value.rg_troncon)
  ) {
    throw new Error(`Invalid railway section ${context}`);
  }

  const endpoints = [
    value.first_recorded_position_m,
    value.last_recorded_position_m,
  ] as const;
  if (!areValidRecordedSectionEndpoints(endpoints, value.milestone_count)) {
    throw new Error(`Invalid railway section ${context}`);
  }
  const [first, last] = endpoints;

  const base = {
    first_recorded_position_m: first,
    last_recorded_position_m: last,
    code_ligne: value.code_ligne,
    lib_ligne: value.lib_ligne,
    milestone_count: value.milestone_count,
    rg_troncon: value.rg_troncon,
  };
  return applySectionGeometry(base, value, context);
}

/** Enforce the metadata requirements for each recorded geometry state. */
function applySectionGeometry(
  base: RailwaySectionDatabaseRowBase,
  value: Record<string, unknown>,
  context: string,
): RailwaySectionDatabaseRow {
  if (
    value.has_geometry === 0 &&
    value.idgaia === null &&
    value.type_ligne === null
  ) {
    return Object.freeze({
      ...base,
      has_geometry: 0,
      idgaia: null,
      type_ligne: null,
    });
  }

  if (
    value.has_geometry === 1 &&
    isNonEmptyString(value.idgaia) &&
    isNonEmptyString(value.type_ligne)
  ) {
    return Object.freeze({
      ...base,
      has_geometry: 1,
      idgaia: value.idgaia,
      type_ligne: value.type_ligne,
    });
  }

  throw new Error(`Invalid railway section ${context}`);
}
