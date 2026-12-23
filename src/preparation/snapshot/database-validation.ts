import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { RailwaySectionId } from "../../typescript/domain/railway-section-id.ts";
import type { RailwaySectionWithGeometry } from "../../typescript/reference/geometry-types.ts";
import type { GenerationSummary } from "./types.ts";
import { validatePointDisplayMetadata } from "./point-display-metadata.ts";
import { validateSectionEndpoints } from "./section-endpoints.ts";
import {
  CHECK_DATABASE_INTEGRITY,
  CHECK_FOREIGN_KEYS,
  CHECK_SCHEMA_VERSION,
  DATABASE_SCHEMA_VERSION,
  FIND_INVALID_SECTION_COUNT,
  FIND_INVALID_MILESTONE_ORDINAL,
  FIND_CONFLICTING_LINE_NAMES,
  SELECT_DATABASE_COUNTS,
  SELECT_GEOMETRIC_SECTIONS,
} from "./queries.ts";

const DATABASE_COUNT_COLUMNS = {
  fallbackSectionCount: "fallback_section_count",
  geometryCount: "geometry_count",
  geometryWithoutMilestoneCount: "geometry_without_milestone_count",
  milestoneCount: "milestone_count",
  railwaySectionCount: "railway_section_count",
} as const satisfies Record<
  Exclude<
    keyof GenerationSummary,
    "duplicateMilestoneCount" | "skippedMilestoneCount"
  >,
  string
>;

/** Compare the populated table counts with the source summary. */
function validateDatabaseCounts(
  row: Record<string, SQLOutputValue> | undefined,
  expected: GenerationSummary,
): void {
  if (row === undefined) {
    throw new Error("Generated database did not return row counts");
  }

  let countsMatch = true;
  for (const [key, column] of Object.entries(DATABASE_COUNT_COLUMNS)) {
    const value = row[column];
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      throw new Error(
        `Generated database returned an invalid ${column.replaceAll("_", " ")}`,
      );
    }
    if (value !== expected[key as keyof typeof DATABASE_COUNT_COLUMNS]) {
      countsMatch = false;
    }
  }
  if (!countsMatch) {
    throw new Error("Generated database row counts do not match their sources");
  }
}

/** Require each drawable section in SQLite to match its GeoJSON feature. */
function validateGeometrySections(
  database: DatabaseSync,
  sections: readonly RailwaySectionWithGeometry[],
): void {
  const geometries = new Map(
    sections.map(
      /** Index the expected geometry by the same identity stored in SQLite. */ (
        section: RailwaySectionWithGeometry,
      ): [string, RailwaySectionWithGeometry] => [
        new RailwaySectionId(section.code, section.rank).value,
        section,
      ],
    ),
  );
  for (const row of database.prepare(SELECT_GEOMETRIC_SECTIONS).iterate()) {
    const id = `${row.code_ligne}:${row.rg_troncon}`;
    const section = geometries.get(id);
    if (
      section === undefined ||
      section.gaiaId !== row.idgaia ||
      section.name !== row.lib_ligne ||
      section.railwayType !== row.type_ligne
    ) {
      throw new Error(`GeoJSON and SQLite disagree for railway section ${id}`);
    }
    geometries.delete(id);
  }
  if (geometries.size !== 0) {
    throw new Error(
      "GeoJSON contains railway sections with no matching SQLite geometry",
    );
  }
}

/** Check the schema, integrity and source counts of a generated database. */
export function validateRailwayDatabase(
  databasePath: string,
  expected: GenerationSummary,
  geometrySections?: readonly RailwaySectionWithGeometry[],
): void {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const version = database.prepare(CHECK_SCHEMA_VERSION).get();
    if (version?.user_version !== DATABASE_SCHEMA_VERSION) {
      throw new Error(
        `Generated database schema version must be ${DATABASE_SCHEMA_VERSION}`,
      );
    }
    const integrity = database.prepare(CHECK_DATABASE_INTEGRITY).get();
    if (integrity?.integrity_check !== "ok") {
      throw new Error("Generated database failed its integrity check");
    }
    if (database.prepare(CHECK_FOREIGN_KEYS).get() !== undefined) {
      throw new Error("Generated database contains an invalid foreign key");
    }
    if (database.prepare(FIND_CONFLICTING_LINE_NAMES).get() !== undefined) {
      throw new Error(
        "Generated database contains conflicting railway line names",
      );
    }
    if (database.prepare(FIND_INVALID_SECTION_COUNT).get() !== undefined) {
      throw new Error(
        "Generated database contains an invalid section milestone count",
      );
    }
    if (database.prepare(FIND_INVALID_MILESTONE_ORDINAL).get() !== undefined) {
      throw new Error(
        "Generated database contains an invalid milestone section position",
      );
    }

    validatePointDisplayMetadata(database);
    validateSectionEndpoints(database);
    validateDatabaseCounts(
      database.prepare(SELECT_DATABASE_COUNTS).get(),
      expected,
    );
    if (geometrySections !== undefined)
      validateGeometrySections(database, geometrySections);
  } finally {
    database.close();
  }
}
