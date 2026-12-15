import type { GeographicBounds } from "../geography/viewport.ts";
import type { MilestoneVisibilityClass } from "./milestone-visibility-class.ts";
import type { MilestoneNeighbours } from "../domain/milestone-neighbours.ts";
import { milestoneRowsToNeighbours } from "./milestone-neighbours-mapper.ts";

import type { Milestone } from "../domain/milestone.ts";
import type { MilestoneId } from "../domain/milestone-id.ts";
import { searchableSectionRowsToRailways } from "./railway-mapper.ts";
import {
  milestoneFromDatabaseRow,
  milestoneRowsToBounds,
} from "./milestone-mapper.ts";
import {
  readMilestoneRow,
  readPreviousMilestoneRow,
  readNextMilestoneRow,
  readCurrentMilestoneRow,
  readRailwayMilestoneBoundRows,
  readSearchableRailwayRows,
  readVisibleMilestoneRows,
  type RailwayReferenceDatabase,
} from "./reader.ts";
import type { Railway } from "../domain/railway.ts";
import type { RailwaySectionId } from "../domain/railway-section-id.ts";
import type { RailwayMilestoneBounds } from "../domain/railway-milestone-bounds.ts";

export async function findVisibleMilestones(
  database: Pick<RailwayReferenceDatabase, "getAllAsync">,
  bounds: GeographicBounds,
  classes: readonly MilestoneVisibilityClass[],
): Promise<readonly Milestone[]> {
  const records = await readVisibleMilestoneRows(database, bounds, classes);
  return records.map((row) =>
    milestoneFromDatabaseRow(row, "visible map point"),
  );
}

export async function findMilestoneNeighbours(
  database: Pick<RailwayReferenceDatabase, "getFirstAsync">,
  id: MilestoneId,
): Promise<MilestoneNeighbours | undefined> {
  const [currentRow, previousRow, nextRow] = await Promise.all([
    readCurrentMilestoneRow(database, id),
    readPreviousMilestoneRow(database, id),
    readNextMilestoneRow(database, id),
  ]);
  return milestoneRowsToNeighbours(currentRow, previousRow, nextRow);
}

export async function findRailwayMilestoneBounds(
  database: Pick<RailwayReferenceDatabase, "getAllAsync">,
  section: RailwaySectionId,
): Promise<RailwayMilestoneBounds> {
  const records = await readRailwayMilestoneBoundRows(database, section);
  return milestoneRowsToBounds(records);
}

export async function loadSearchableRailways(
  database: Pick<RailwayReferenceDatabase, "getAllAsync">,
): Promise<readonly Railway[]> {
  const records = await readSearchableRailwayRows(database);
  return searchableSectionRowsToRailways(records);
}

export async function findMilestone(
  database: Pick<RailwayReferenceDatabase, "getFirstAsync">,
  input: MilestoneId,
): Promise<Milestone | undefined> {
  const record = await readMilestoneRow(database, input);
  return record === null
    ? undefined
    : milestoneFromDatabaseRow(record, "lookup result");
}
