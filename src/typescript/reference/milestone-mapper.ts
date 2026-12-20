import { RailwaySectionId } from "../domain/railway-section-id.ts";
import { MilestoneId } from "../domain/milestone-id.ts";
import { Milestone } from "../domain/milestone.ts";
import type { RailwayMilestoneBounds } from "../domain/railway-milestone-bounds.ts";
import { decodeKilometricPointDatabaseRow } from "./records.ts";

/** Build a domain point from a validated SQL result. */
export function milestoneFromDatabaseRow(
  value: unknown,
  context: string,
): Milestone {
  const row = decodeKilometricPointDatabaseRow(value, context);
  return new Milestone({
    id: new MilestoneId(
      new RailwaySectionId(row.code_ligne, row.rg_troncon),
      row.position_m,
    ),
    coordinates: { latitude: row.latitude, longitude: row.longitude },
    label: row.label,
  });
}

/** Use the first and last query results as the section's recorded boundaries. */
export function milestoneRowsToBounds(
  rows: readonly unknown[],
): RailwayMilestoneBounds {
  const points = rows.map(
    /** Decode each endpoint row before constructing the recorded bounds. */ (
      row: unknown,
    ): Milestone => milestoneFromDatabaseRow(row, "section boundary"),
  );
  return { first: points[0], last: points.at(-1) };
}
