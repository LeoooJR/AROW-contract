import type { GeographicBounds } from "../geography/viewport.ts";
import type { MilestoneVisibilityClass } from "./milestone-visibility-class.ts";

import type { MilestoneId } from "../domain/milestone-id.ts";
import type { RailwaySectionId } from "../domain/railway-section-id.ts";
import {
  FIND_MILESTONE_QUERY,
  FIND_PREVIOUS_MILESTONE_QUERY,
  FIND_NEXT_MILESTONE_QUERY,
  FIND_CURRENT_MILESTONE_QUERY,
  FIND_RAILWAY_MILESTONE_BOUNDS_QUERY,
  LOAD_SEARCHABLE_RAILWAYS_QUERY,
  visibleMilestonesQuery,
} from "./queries.ts";

type RailwayBindValue = string | number;

export interface RailwayReferenceDatabase {
  getAllAsync(
    sql: string,
    ...parameters: RailwayBindValue[]
  ): Promise<readonly unknown[]>;
  getFirstAsync(
    sql: string,
    ...parameters: RailwayBindValue[]
  ): Promise<unknown | null>;
}

export function readVisibleMilestoneRows(
  database: Pick<RailwayReferenceDatabase, "getAllAsync">,
  bounds: GeographicBounds,
  classes: readonly MilestoneVisibilityClass[],
): Promise<readonly unknown[]> {
  const [west, south, east, north] = bounds;
  return database.getAllAsync(
    visibleMilestonesQuery(classes, west > east),
    south,
    north,
    west,
    east,
    ...classes,
  );
}

export function readPreviousMilestoneRow(
  database: Pick<RailwayReferenceDatabase, "getFirstAsync">,
  id: MilestoneId,
): Promise<unknown | null> {
  return database.getFirstAsync(
    FIND_PREVIOUS_MILESTONE_QUERY,
    id.lineCode,
    id.sectionRank,
    id.positionMeters,
  );
}

export function readNextMilestoneRow(
  database: Pick<RailwayReferenceDatabase, "getFirstAsync">,
  id: MilestoneId,
): Promise<unknown | null> {
  return database.getFirstAsync(
    FIND_NEXT_MILESTONE_QUERY,
    id.lineCode,
    id.sectionRank,
    id.positionMeters,
  );
}

export function readCurrentMilestoneRow(
  database: Pick<RailwayReferenceDatabase, "getFirstAsync">,
  id: MilestoneId,
): Promise<unknown | null> {
  return database.getFirstAsync(
    FIND_CURRENT_MILESTONE_QUERY,
    id.lineCode,
    id.sectionRank,
    id.positionMeters,
  );
}

export function readSearchableRailwayRows(
  database: Pick<RailwayReferenceDatabase, "getAllAsync">,
): Promise<readonly unknown[]> {
  return database.getAllAsync(LOAD_SEARCHABLE_RAILWAYS_QUERY);
}

export function readMilestoneRow(
  database: Pick<RailwayReferenceDatabase, "getFirstAsync">,
  input: MilestoneId,
): Promise<unknown | null> {
  return database.getFirstAsync(
    FIND_MILESTONE_QUERY,
    input.lineCode,
    input.sectionRank,
    input.positionMeters,
  );
}

export function readRailwayMilestoneBoundRows(
  database: Pick<RailwayReferenceDatabase, "getAllAsync">,
  section: RailwaySectionId,
): Promise<readonly unknown[]> {
  return database.getAllAsync(
    FIND_RAILWAY_MILESTONE_BOUNDS_QUERY,
    section.lineCode,
    section.sectionRank,
  );
}
