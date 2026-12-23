import assert from "node:assert/strict";
import { test, describe, beforeEach, afterEach } from "node:test";
import { each } from "../cases.ts";

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { FIND_CURRENT_MILESTONE_QUERY } from "../../src/typescript/reference/queries.ts";
import {
  completeRailwaySections,
  createRailwayDatabase,
} from "../../src/preparation/import/database.ts";
import { validateRailwayDatabase } from "../../src/preparation/snapshot/database-validation.ts";
import { SELECT_DATABASE_COUNTS } from "../../src/preparation/snapshot/queries.ts";
import type { GenerationSummary } from "../../src/preparation/snapshot/types.ts";
import type { RailwaySectionWithGeometry } from "../../src/typescript/reference/geometry-types.ts";
import type { Milestone } from "../../src/preparation/import/types.ts";

const geometrySections: readonly RailwaySectionWithGeometry[] = [1, 2, 3].map(
  /** Convert fixture values to the comparison shape used by this test. */ (
    rank: number,
  ): {
    code: string;
    gaiaId: string;
    hasGeometry: 1;
    name: string;
    railwayType: string;
    rank: number;
  } => ({
    code: "001000",
    gaiaId: `gaia-${rank}`,
    hasGeometry: 1,
    name: "Test railway",
    railwayType: "Ligne",
    rank,
  }),
);

/** Prepare the point used by the surrounding test cases. */
function point(code: string, rank: number, positionMeters: number): Milestone {
  return Object.freeze({
    code,
    label: `${Math.floor(positionMeters / 1000)}+${String(positionMeters % 1000).padStart(3, "0")}`,
    latitude: 45,
    longitude: 4,
    positionMeters,
    rank,
  });
}

const milestones = Object.freeze([
  point("001000", 1, 150_000),
  point("002000", 1, 99_500),
  point("001000", 1, 99_000),
  point("001000", 2, 100_000),
  point("001000", 1, 100_000),
]);
const sections = completeRailwaySections(geometrySections, milestones);
const summary: GenerationSummary = {
  duplicateMilestoneCount: 0,
  fallbackSectionCount: 1,
  geometryCount: 3,
  geometryWithoutMilestoneCount: 1,
  milestoneCount: 5,
  railwaySectionCount: 4,
  skippedMilestoneCount: 0,
};

describe("generated section milestone metadata", /** Exercise generated section milestone metadata across its supported and rejected inputs. */ (): void => {
  test("fallback ranks inherit their known line name", /** Exercise the case where fallback ranks inherit their known line name. */ function verifyFallbackRanksInheritTheirKnownLineName(): void {
    const completed = completeRailwaySections(geometrySections, [
      point("001000", 4, 100_000),
    ]);
    assert.partialDeepStrictEqual(
      completed.find(
        /** Set up or exercise this case for the surrounding assertion. */ (
          section: import("../../src/typescript/reference/geometry-types.ts").RailwaySection,
        ): boolean => section.rank === 4,
      ),
      {
        code: "001000",
        name: "Test railway",
        hasGeometry: 0,
      },
    );
  });
  let directory: string;
  let path: string;

  beforeEach(
    /** Set up or exercise this case for the surrounding assertion. */ (): void => {
      directory = mkdtempSync(join(tmpdir(), "arow-section-metadata-"));
      path = join(directory, "reference.sqlite");
      createRailwayDatabase(path, sections, milestones);
    },
  );

  afterEach(
    /** Set up or exercise this case for the surrounding assertion. */ (): void =>
      rmSync(directory, { recursive: true, force: true }),
  );

  for (const key of [
    "fallbackSectionCount",
    "geometryCount",
    "geometryWithoutMilestoneCount",
    "milestoneCount",
    "railwaySectionCount",
  ] as const) {
    test(`rejects a snapshot with an incorrect ${key}`, /** Run the fixture with the values from this row. */ (): void => {
      assert.throws(
        /** Invoke the operation with the invalid input under test. */ (): void =>
          validateRailwayDatabase(path, {
            ...summary,
            [key]: summary[key] + 1,
          }),
        { message: "Generated database row counts do not match their sources" },
      );
    });
  }

  test("ignores import-report counts when validating SQLite totals", /** Verify that the implementation ignores import-report counts when validating SQLite totals. */ function verifyIgnoresImportReportCountsWhenValidatingSQLite(): void {
    assert.doesNotThrow(
      /** Invoke the operation with the accepted input under test. */ (): void =>
        validateRailwayDatabase(path, {
          ...summary,
          duplicateMilestoneCount: 1,
          skippedMilestoneCount: 2,
        }),
    );
  });

  for (const [kind, query, message] of [
    ["no row", "SELECT 1 WHERE 0", "did not return row counts"],
    [
      "a missing column",
      `SELECT fallback_section_count, geometry_count,
        geometry_without_milestone_count, railway_section_count
        FROM (${SELECT_DATABASE_COUNTS})`,
      "returned an invalid milestone count",
    ],
    ...["NULL", "'1'", "0.5", "-1"].map(
      /** Convert fixture values to the comparison shape used by this test. */ (
        value: string,
      ): string[] => [
        `an invalid counter (${value})`,
        `SELECT ${value} AS fallback_section_count`,
        "returned an invalid fallback section count",
      ],
    ),
  ]) {
    test(`rejects ${kind} in the SQLite count result`, /** Run the fixture with the values from this row. */ (t: test.TestContext): void => {
      const prepare = DatabaseSync.prototype.prepare;
      t.mock.method(
        DatabaseSync.prototype,
        "prepare",
        /** Set up or exercise this case for the surrounding assertion. */
        function (
          this: DatabaseSync,
          sql: string,
        ): import("node:sqlite").StatementSync {
          return prepare.call(
            this,
            sql === SELECT_DATABASE_COUNTS ? query : sql,
          );
        },
      );
      assert.throws(
        /** Invoke the operation with the invalid input under test. */ (): void =>
          validateRailwayDatabase(path, summary),
        {
          message: `Generated database ${message}`,
        },
      );
    });
  }

  test("counts exact sections and assigns numeric ordinals without mutating unsorted input", /** Exercise the case where counts exact sections and assigns numeric ordinals without mutating unsorted input. */ function verifyCountsExactSectionsAndAssignsNumericOrdinals(): void {
    const database = new DatabaseSync(path, { readOnly: true });
    try {
      assert.deepEqual(
        { ...database.prepare("PRAGMA user_version").get() },
        {
          user_version: 5,
        },
      );
      assert.deepEqual(
        database
          .prepare(
            "SELECT code_ligne, rg_troncon, milestone_count FROM railway_sections ORDER BY code_ligne, rg_troncon",
          )
          .all()
          .map(
            /** Convert fixture values to the comparison shape used by this test. */ (
              row: Record<string, import("node:sqlite").SQLOutputValue>,
            ): { [x: string]: import("node:sqlite").SQLOutputValue } => ({
              ...row,
            }),
          ),
        [
          { code_ligne: "001000", rg_troncon: 1, milestone_count: 3 },
          { code_ligne: "001000", rg_troncon: 2, milestone_count: 1 },
          { code_ligne: "001000", rg_troncon: 3, milestone_count: 0 },
          { code_ligne: "002000", rg_troncon: 1, milestone_count: 1 },
        ],
      );
      assert.deepEqual(
        database
          .prepare(
            "SELECT position_m, position_in_section FROM kilometric_points WHERE code_ligne = '001000' AND rg_troncon = 1 ORDER BY position_m",
          )
          .all()
          .map(
            /** Convert fixture values to the comparison shape used by this test. */ (
              row: Record<string, import("node:sqlite").SQLOutputValue>,
            ): { [x: string]: import("node:sqlite").SQLOutputValue } => ({
              ...row,
            }),
          ),
        [
          { position_m: 99_000, position_in_section: 1 },
          { position_m: 100_000, position_in_section: 2 },
          { position_m: 150_000, position_in_section: 3 },
        ],
      );
      assert.equal(milestones[0].positionMeters, 150_000);
      assert.doesNotThrow(
        /** Invoke the operation with the accepted input under test. */ (): void =>
          validateRailwayDatabase(path, summary),
      );
    } finally {
      database.close();
    }
  });

  each([
    [
      "class",
      "UPDATE kilometric_points SET visibility_class = 2 WHERE position_m = 99000",
    ],
    ["index", "DROP INDEX kilometric_points_display_idx"],
    [
      "index",
      "DROP INDEX kilometric_points_display_idx; CREATE INDEX kilometric_points_display_idx ON kilometric_points(visibility_class, latitude, longitude)",
    ],
    [
      "index",
      "DROP INDEX kilometric_points_display_idx; CREATE INDEX kilometric_points_display_idx ON kilometric_points(visibility_class, longitude, latitude, label)",
    ],
    [
      "index",
      "DROP INDEX kilometric_points_display_idx; CREATE INDEX kilometric_points_display_idx ON kilometric_points(visibility_class, longitude, latitude) WHERE visibility_class = 0",
    ],
    [
      "count",
      "UPDATE railway_sections SET milestone_count = 4 WHERE code_ligne = '001000' AND rg_troncon = 1",
    ],
    [
      "count",
      "UPDATE railway_sections SET milestone_count = CASE rg_troncon WHEN 1 THEN 2 WHEN 2 THEN 2 ELSE milestone_count END WHERE code_ligne = '001000'",
    ],
    [
      "position",
      "UPDATE kilometric_points SET position_in_section = 4 - position_in_section WHERE code_ligne = '001000' AND rg_troncon = 1",
    ],
    [
      "position",
      "UPDATE kilometric_points SET position_in_section = 1 WHERE code_ligne = '001000' AND rg_troncon = 1",
    ],
  ])(
    "rejects corrupt %s metadata independently of snapshot totals",
    /** Require rejection of corrupt. */ function verifyRejectsCorrupt(
      kind: string,
      sql: string,
    ): void {
      const database = new DatabaseSync(path);
      database.exec(sql);
      database.close();
      assert.throws(
        /** Invoke the operation with the invalid input under test. */ (): void =>
          validateRailwayDatabase(path, summary),
        kind === "count"
          ? "invalid section milestone count"
          : kind === "class"
            ? "invalid point visibility class"
            : kind === "index"
              ? "missing or invalid point display index"
              : "invalid milestone section position",
      );
    },
  );

  test("rejects duplicate points and rolls back generated tables", /** Require rejection of duplicate points and rolls back generated tables. */ function verifyRejectsDuplicatePointsAndRollsBackGenerated(): void {
    const duplicatePath = join(directory, "duplicate.sqlite");
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): void =>
        createRailwayDatabase(duplicatePath, sections, [
          ...milestones,
          milestones[0],
        ]),
    );
    const database = new DatabaseSync(duplicatePath, { readOnly: true });
    try {
      assert.deepEqual(
        database
          .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
          .all()
          .map(
            /** Convert fixture values to the comparison shape used by this test. */ (
              row: Record<string, import("node:sqlite").SQLOutputValue>,
            ): { [x: string]: import("node:sqlite").SQLOutputValue } => ({
              ...row,
            }),
          ),
        [],
      );
    } finally {
      database.close();
    }
  });

  test("stores exact endpoints for unsorted, empty, single and fallback sections", /** Exercise the case where stores exact endpoints for unsorted, empty, single and fallback sections. */ function verifyStoresExactEndpointsForUnsortedEmptySingle(): void {
    const database = new DatabaseSync(path, { readOnly: true });
    try {
      assert.deepEqual(
        database
          .prepare(
            "SELECT first_recorded_position_m, last_recorded_position_m FROM railway_sections ORDER BY code_ligne, rg_troncon",
          )
          .all()
          .map(
            /** Convert fixture values to the comparison shape used by this test. */ (
              row: Record<string, import("node:sqlite").SQLOutputValue>,
            ): { [x: string]: import("node:sqlite").SQLOutputValue } => ({
              ...row,
            }),
          ),
        [
          {
            first_recorded_position_m: 99000,
            last_recorded_position_m: 150000,
          },
          {
            first_recorded_position_m: 100000,
            last_recorded_position_m: 100000,
          },
          { first_recorded_position_m: null, last_recorded_position_m: null },
          { first_recorded_position_m: 99500, last_recorded_position_m: 99500 },
        ],
      );
    } finally {
      database.close();
    }
  });

  test("rejects a referenced interior point as an endpoint", /** Require rejection of a referenced interior point as an endpoint. */ function verifyRejectsAReferencedInteriorPointAsAn(): void {
    const database = new DatabaseSync(path);
    database.exec(
      "PRAGMA foreign_keys = ON; UPDATE railway_sections SET last_recorded_position_m = 100000 WHERE code_ligne = '001000' AND rg_troncon = 1",
    );
    assert.deepEqual(
      database
        .prepare("PRAGMA foreign_key_check")
        .all()
        .map(
          /** Convert fixture values to the comparison shape used by this test. */ (
            row: Record<string, import("node:sqlite").SQLOutputValue>,
          ): { [x: string]: import("node:sqlite").SQLOutputValue } => ({
            ...row,
          }),
        ),
      [],
    );
    database.close();
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): void =>
        validateRailwayDatabase(path, summary),
      {
        message: new RegExp("invalid recorded section endpoints"),
      },
    );
  });

  test("rejects endpoint constraints changed from deferred to immediate", /** Require rejection of endpoint constraints changed from deferred to immediate. */ function verifyRejectsEndpointConstraintsChangedFromDeferredTo(): void {
    const database = new DatabaseSync(path, { defensive: false });
    database.exec(
      "PRAGMA writable_schema = ON; UPDATE sqlite_schema SET sql = replace(sql, 'DEFERRABLE INITIALLY DEFERRED', 'NOT DEFERRABLE INITIALLY IMMEDIATE') WHERE name = 'railway_sections'; PRAGMA writable_schema = OFF",
    );
    database.close();
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): void =>
        validateRailwayDatabase(path, summary),
      {
        message: new RegExp("invalid section endpoint schema"),
      },
    );
  });

  test("enforces class constraints and creates planner statistics after bulk insertion", /** Exercise the case where enforces class constraints and creates planner statistics after bulk insertion. */ function verifyEnforcesClassConstraintsAndCreatesPlannerStatistics(): void {
    const database = new DatabaseSync(path);
    try {
      for (const value of ["NULL", "-1", "4", "0.5"]) {
        assert.throws(
          /** Invoke the operation with the invalid input under test. */ (): void =>
            database.exec(
              `UPDATE kilometric_points SET visibility_class = ${value}`,
            ),
        );
      }
      assert.notEqual(
        database
          .prepare(
            "SELECT stat FROM sqlite_stat1 WHERE idx = 'kilometric_points_display_idx'",
          )
          .get(),
        undefined,
      );
      assert.deepEqual(
        database
          .prepare(
            "SELECT position_m, visibility_class FROM kilometric_points ORDER BY code_ligne, rg_troncon, position_m",
          )
          .all()
          .map(
            /** Convert fixture values to the comparison shape used by this test. */ (
              row: Record<string, import("node:sqlite").SQLOutputValue>,
            ): { [x: string]: import("node:sqlite").SQLOutputValue } => ({
              ...row,
            }),
          ),
        [
          { position_m: 99000, visibility_class: 0 },
          { position_m: 100000, visibility_class: 0 },
          { position_m: 150000, visibility_class: 0 },
          { position_m: 100000, visibility_class: 0 },
          { position_m: 99500, visibility_class: 1 },
        ],
      );
    } finally {
      database.close();
    }
  });

  test("rejects names that would prevent loading the searchable catalogue", /** Require rejection of names that would prevent loading the searchable catalogue. */ function verifyRejectsNamesThatWouldPreventLoadingThe(): void {
    const database = new DatabaseSync(path);
    database.exec(
      "UPDATE railway_sections SET lib_ligne = 'Conflicting name' WHERE code_ligne = '001000' AND rg_troncon = 2",
    );
    database.close();
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): void =>
        validateRailwayDatabase(path, summary),
      {
        message: new RegExp("conflicting railway line names"),
      },
    );
  });

  test("reads stored metadata using two primary-key searches without aggregates", /** Exercise the case where reads stored metadata using two primary-key searches without aggregates. */ function verifyReadsStoredMetadataUsingTwoPrimaryKey(): void {
    const database = new DatabaseSync(path, { readOnly: true });
    try {
      assert.partialDeepStrictEqual(
        database
          .prepare(FIND_CURRENT_MILESTONE_QUERY)
          .get("001000", 1, 100_000),
        { position_in_section: 2, total: 3 },
      );
      assert.doesNotMatch(FIND_CURRENT_MILESTONE_QUERY, /COUNT\s*\(/i);
      const plan = database
        .prepare(`EXPLAIN QUERY PLAN ${FIND_CURRENT_MILESTONE_QUERY}`)
        .all("001000", 1, 100_000);
      assert.ok(
        plan.some(
          /** Set up or exercise this case for the surrounding assertion. */ (
            row: Record<string, import("node:sqlite").SQLOutputValue>,
          ): boolean =>
            String(row.detail).includes("SEARCH current USING PRIMARY KEY"),
        ),
      );
      assert.ok(
        plan.some(
          /** Set up or exercise this case for the surrounding assertion. */ (
            row: Record<string, import("node:sqlite").SQLOutputValue>,
          ): boolean =>
            String(row.detail).includes("SEARCH section USING PRIMARY KEY"),
        ),
      );
      assert.equal(
        plan.some(
          /** Set up or exercise this case for the surrounding assertion. */ (
            row: Record<string, import("node:sqlite").SQLOutputValue>,
          ): boolean => /SCAN|SUBQUERY/.test(String(row.detail)),
        ),
        false,
      );
    } finally {
      database.close();
    }
  });
});
