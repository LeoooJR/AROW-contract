import assert from "node:assert/strict";
import { test } from "node:test";

import { DatabaseSync } from "node:sqlite";
import type { RailwayReferenceDatabase } from "../../src/typescript/reference/repository.ts";
import { findVisibleMilestones } from "../../src/typescript/reference/repository.ts";
import {
  MILESTONE_DISPLAY_CLASSES,
  milestoneVisibilityClassForPosition,
} from "../../src/typescript/reference/milestone-visibility-class.ts";
import { milestoneFromDatabaseRow } from "../../src/typescript/reference/milestone-mapper.ts";

test("viewport SQL includes boundary points and both sides of the antimeridian", /** Exercise the case where viewport SQL includes boundary points and both sides of the antimeridian. */ async function verifyViewportSQLIncludesBoundaryPointsAndBoth(): Promise<void> {
  const database = new DatabaseSync(":memory:");
  try {
    database.exec(
      "CREATE TABLE kilometric_points(code_ligne TEXT, rg_troncon INTEGER, position_m INTEGER, label TEXT, latitude REAL, longitude REAL, position_in_section INTEGER, visibility_class INTEGER)",
    );
    const statement = database.prepare(
      "INSERT INTO kilometric_points VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const insert = {
      run: /** Supply a deterministic response for the caller under test. */ (
        code: string,
        rank: number,
        position: number,
        label: string,
        latitude: number,
        longitude: number,
        ordinal: number,
      ): import("node:sqlite").StatementResultingChanges =>
        statement.run(
          code,
          rank,
          position,
          label,
          latitude,
          longitude,
          ordinal,
          milestoneVisibilityClassForPosition(position),
        ),
    };
    insert.run("001000", 1, 0, "000+000", 45, 4, 1);
    insert.run("001000", 1, 100, "000+100", 46, 5, 2);
    insert.run("001000", 1, 200, "000+200", 46.1, 5.1, 3);
    insert.run("002000", 1, 0, "000+000", 0, 179.5, 1);
    insert.run("002000", 1, 100, "000+100", 0, -179.5, 2);
    const adapter = {
      getAllAsync:
        /** Supply a deterministic response for the caller under test. */ async (
          sql: string,
          ...params: number[]
        ): Promise<Record<string, import("node:sqlite").SQLOutputValue>[]> =>
          database.prepare(sql).all(...params),
    } as unknown as Pick<RailwayReferenceDatabase, "getAllAsync">;
    const visible = await findVisibleMilestones(
      adapter,
      [4, 45, 5, 46],
      MILESTONE_DISPLAY_CLASSES[1],
    );
    assert.deepEqual(
      visible.map(
        /** Convert fixture values to the comparison shape used by this test. */ (
          point: import("../../src/typescript/domain/milestone.ts").Milestone,
        ): string => point.label,
      ),
      ["000+000", "000+100"],
    );
    assert.deepEqual(visible[0].coordinates, { latitude: 45, longitude: 4 });
    const wrapped = await findVisibleMilestones(
      adapter,
      [179, -1, -179, 1],
      MILESTONE_DISPLAY_CLASSES[1],
    );
    assert.deepEqual(
      wrapped.map(
        /** Convert fixture values to the comparison shape used by this test. */ (
          point: import("../../src/typescript/domain/milestone.ts").Milestone,
        ): string => point.id.value,
      ),
      ["002000:1:0", "002000:1:100"],
    );
    assert.deepEqual(
      await findVisibleMilestones(
        adapter,
        [10, 10, 11, 11],
        MILESTONE_DISPLAY_CLASSES[1],
      ),
      [],
    );
    for (const interval of [1000, 500, 100, 1] as const) {
      insert.run(
        "003000",
        1,
        interval,
        `${Math.floor(interval / 1000)}+${String(interval % 1000).padStart(3, "0")}`,
        45.5,
        4.5,
        1,
      );
      insert.run(
        "004000",
        1,
        interval,
        `${Math.floor(interval / 1000)}+${String(interval % 1000).padStart(3, "0")}`,
        0,
        -179.5,
        1,
      );
    }
    insert.run("005000", 1, 772, "000+772", 45.5, 4.5, 1);
    for (const interval of [1000, 500, 100, 1] as const) {
      const ordinary = await findVisibleMilestones(
        adapter,
        [4, 45, 5, 46],
        MILESTONE_DISPLAY_CLASSES[interval],
      );
      const crossing = await findVisibleMilestones(
        adapter,
        [179, -1, -179, 1],
        MILESTONE_DISPLAY_CLASSES[interval],
      );
      for (const [points, bounds, longitudePredicate] of [
        [ordinary, [45, 46, 4, 5], "longitude BETWEEN ? AND ?"],
        [crossing, [-1, 1, 179, -179], "(longitude >= ? OR longitude <= ?)"],
      ] as const) {
        const previousRows = database
          .prepare(
            `
          SELECT * FROM kilometric_points
          WHERE latitude BETWEEN ? AND ? AND ${longitudePredicate}
            AND position_m % ? = 0
          ORDER BY code_ligne, rg_troncon, position_m
        `,
          )
          .all(...bounds, interval);
        assert.deepEqual(
          points,
          previousRows.map(
            /** Convert fixture values to the comparison shape used by this test. */ (
              row: Record<string, import("node:sqlite").SQLOutputValue>,
            ): import("../../src/typescript/domain/milestone.ts").Milestone =>
              milestoneFromDatabaseRow(row, "baseline"),
          ),
        );
      }
      const expected = [1, 100, 500, 1000].filter(
        /** Select the fixture entries that participate in this assertion. */ (
          position: number,
        ): boolean => position % interval === 0,
      );
      assert.deepEqual(
        ordinary
          .filter(
            /** Select the fixture entries that participate in this assertion. */ (
              point: import("../../src/typescript/domain/milestone.ts").Milestone,
            ): boolean => point.lineCode === "003000",
          )
          .map(
            /** Convert fixture values to the comparison shape used by this test. */ (
              point: import("../../src/typescript/domain/milestone.ts").Milestone,
            ): number => point.positionMeters,
          ),
        expected,
      );
      assert.deepEqual(
        crossing
          .filter(
            /** Select the fixture entries that participate in this assertion. */ (
              point: import("../../src/typescript/domain/milestone.ts").Milestone,
            ): boolean => point.lineCode === "004000",
          )
          .map(
            /** Convert fixture values to the comparison shape used by this test. */ (
              point: import("../../src/typescript/domain/milestone.ts").Milestone,
            ): number => point.positionMeters,
          ),
        expected,
      );
      assert.equal(
        ordinary.find(
          /** Set up or exercise this case for the surrounding assertion. */ (
            point: import("../../src/typescript/domain/milestone.ts").Milestone,
          ): boolean => point.positionMeters === 0,
        )?.label,
        "000+000",
      );
      assert.deepEqual(
        ordinary
          .filter(
            /** Select the fixture entries that participate in this assertion. */ (
              point: import("../../src/typescript/domain/milestone.ts").Milestone,
            ): boolean => point.lineCode === "005000",
          )
          .map(
            /** Convert fixture values to the comparison shape used by this test. */ (
              point: import("../../src/typescript/domain/milestone.ts").Milestone,
            ): string => point.label,
          ),
        interval === 1 ? ["000+772"] : [],
      );
    }
  } finally {
    database.close();
  }
});
