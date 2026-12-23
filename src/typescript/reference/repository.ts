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
  FIND_MILESTONE_QUERY,
  FIND_PREVIOUS_MILESTONE_QUERY,
  FIND_NEXT_MILESTONE_QUERY,
  FIND_CURRENT_MILESTONE_QUERY,
  FIND_RAILWAY_MILESTONE_BOUNDS_QUERY,
  LOAD_SEARCHABLE_RAILWAYS_QUERY,
  visibleMilestonesQuery,
} from "./queries.ts";
import type { Railway } from "../domain/railway.ts";
import type { RailwaySectionId } from "../domain/railway-section-id.ts";
import type { RailwayMilestoneBounds } from "../domain/railway-milestone-bounds.ts";

type RailwayBindValue = string | number;

export interface RailwayReferenceDatabase {
  /** Read every raw row matching a repository query using the caller's SQLite adapter. */
  getAllAsync(
    sql: string,
    ...parameters: RailwayBindValue[]
  ): Promise<readonly unknown[]>;
  /** Return null when the query has no row. Other values are decoded at the repository boundary. */
  getFirstAsync(
    sql: string,
    ...parameters: RailwayBindValue[]
  ): Promise<unknown>;
}

/** Bind the three components of a milestone identity in SQL key order. */
function readPointRow(
  database: Pick<RailwayReferenceDatabase, "getFirstAsync">,
  query: string,
  id: MilestoneId,
): Promise<unknown> {
  return database.getFirstAsync(
    query,
    id.lineCode,
    id.sectionRank,
    id.positionMeters,
  );
}

/** Read the display classes in the viewport, including across the antimeridian. */
export async function findVisibleMilestones(
  database: Pick<RailwayReferenceDatabase, "getAllAsync">,
  bounds: GeographicBounds,
  classes: readonly MilestoneVisibilityClass[],
): Promise<readonly Milestone[]> {
  const [west, south, east, north] = bounds;
  const records = await database.getAllAsync(
    visibleMilestonesQuery(classes, west > east ? "wrapped" : "ordinary"),
    south,
    north,
    west,
    east,
    ...classes,
  );
  return records.map(
    /** Validate map points before returning them to callers. */ (
      row: unknown,
    ): Milestone => milestoneFromDatabaseRow(row, "visible map point"),
  );
}

/** Supply adjacent points and progress for navigation within a section. */
export async function findMilestoneNeighbours(
  database: Pick<RailwayReferenceDatabase, "getFirstAsync">,
  id: MilestoneId,
): Promise<MilestoneNeighbours | undefined> {
  const [currentRow, previousRow, nextRow] = await Promise.all([
    readPointRow(database, FIND_CURRENT_MILESTONE_QUERY, id),
    readPointRow(database, FIND_PREVIOUS_MILESTONE_QUERY, id),
    readPointRow(database, FIND_NEXT_MILESTONE_QUERY, id),
  ]);
  return milestoneRowsToNeighbours(currentRow, previousRow, nextRow);
}

/** Supply the first and last recorded points for the section's PK limits. */
export async function findRailwayMilestoneBounds(
  database: Pick<RailwayReferenceDatabase, "getAllAsync">,
  section: RailwaySectionId,
): Promise<RailwayMilestoneBounds> {
  const records = await database.getAllAsync(
    FIND_RAILWAY_MILESTONE_BOUNDS_QUERY,
    section.lineCode,
    section.sectionRank,
  );
  return milestoneRowsToBounds(records);
}

/** Load sections with recorded PKs for catalogue search. */
export async function loadSearchableRailways(
  database: Pick<RailwayReferenceDatabase, "getAllAsync">,
): Promise<readonly Railway[]> {
  const records = await database.getAllAsync(LOAD_SEARCHABLE_RAILWAYS_QUERY);
  return searchableSectionRowsToRailways(records);
}

/** Resolve the exact section and PK selected by the caller. */
export async function findMilestone(
  database: Pick<RailwayReferenceDatabase, "getFirstAsync">,
  input: MilestoneId,
): Promise<Milestone | undefined> {
  const record = await readPointRow(database, FIND_MILESTONE_QUERY, input);
  return record === null
    ? undefined
    : milestoneFromDatabaseRow(record, "lookup result");
}
