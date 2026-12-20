import { RailwaySectionId } from "../../typescript/domain/railway-section-id.ts";
import type { KilometricPointDatabaseRow } from "../../typescript/reference/records.ts";
import type { Milestone } from "./types.ts";
import { milestoneVisibilityClassForPosition } from "../../typescript/reference/milestone-visibility-class.ts";

/** Calculate section ordinals and display classes in ascending PK order. */
export function milestoneRowsBySection(
  milestones: readonly Milestone[],
): ReadonlyMap<string, readonly KilometricPointDatabaseRow[]> {
  const groups = new Map<string, Milestone[]>();
  for (const milestone of milestones) {
    const id = new RailwaySectionId(milestone.code, milestone.rank).value;
    const group = groups.get(id) ?? [];
    group.push(milestone);
    groups.set(id, group);
  }

  const rowsBySection = new Map<
    string,
    readonly KilometricPointDatabaseRow[]
  >();
  for (const [id, group] of groups) {
    rowsBySection.set(id, group.sort(comparePositions).map(toDatabaseRow));
  }
  return rowsBySection;
}

/** Assign section ordinals in exact PK order. */
function comparePositions(left: Milestone, right: Milestone): number {
  return left.positionMeters - right.positionMeters;
}

/** Add the one-based ordinal and visibility class required by reference queries. */
function toDatabaseRow(
  milestone: Milestone,
  index: number,
): KilometricPointDatabaseRow {
  return {
    code_ligne: milestone.code,
    label: milestone.label,
    latitude: milestone.latitude,
    longitude: milestone.longitude,
    position_in_section: index + 1,
    visibility_class: milestoneVisibilityClassForPosition(
      milestone.positionMeters,
    ),
    position_m: milestone.positionMeters,
    rg_troncon: milestone.rank,
  };
}
