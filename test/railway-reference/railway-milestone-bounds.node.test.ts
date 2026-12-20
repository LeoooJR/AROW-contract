import assert from "node:assert/strict";
import { test, mock } from "node:test";

import { DatabaseSync } from "node:sqlite";
import type { RailwayReferenceDatabase } from "../../src/typescript/reference/repository.ts";
import { RailwaySectionId } from "../../src/typescript/domain/railway-section-id.ts";
import { findRailwayMilestoneBounds } from "../../src/typescript/reference/repository.ts";

test("uses numeric PK bounds within the exact section, including empty and single-point sections", /** Verify that the implementation uses numeric PK bounds within the exact section, including empty and single-point sections. */ async function verifyUsesNumericPKBoundsWithinTheExact(): Promise<void> {
  const database = new DatabaseSync(":memory:");
  database.exec(
    "CREATE TABLE kilometric_points (code_ligne TEXT, rg_troncon INTEGER, position_m INTEGER, label TEXT, latitude REAL, longitude REAL, position_in_section INTEGER, visibility_class INTEGER)",
  );
  database.exec(`INSERT INTO kilometric_points VALUES
    ('893000', 1, 99000, '99+000', 45, 4, 1, 0),
    ('893000', 1, 100000, '100+000', 46, 5, 3, 0),
    ('893000', 1, 99500, '99+500', 45.5, 4.5, 2, 1),
    ('893000', 2, 1000, '1+000', 47, 6, 1, 0),
    ('894000', 1, 0, '0+000', 48, 7, 1, 0)`);
  database.exec(`CREATE TABLE railway_sections (code_ligne TEXT, rg_troncon INTEGER, first_recorded_position_m INTEGER, last_recorded_position_m INTEGER);
    INSERT INTO railway_sections VALUES
      ('893000', 1, 99000, 100000), ('893000', 2, 1000, 1000),
      ('893000', 3, NULL, NULL), ('894000', 1, 0, 0)`);
  const source: Pick<RailwayReferenceDatabase, "getAllAsync"> = {
    getAllAsync: mock.fn(
      /** Supply a deterministic response for the caller under test. */ async (
        sql: string,
        ...parameters: (string | number)[]
      ): Promise<Record<string, import("node:sqlite").SQLOutputValue>[]> =>
        database.prepare(sql).all(...parameters),
    ),
  };
  try {
    const bounds = await findRailwayMilestoneBounds(
      source,
      new RailwaySectionId("893000", 1),
    );
    assert.equal(bounds.first?.label, "99+000");
    assert.equal(bounds.last?.label, "100+000");
    assert.deepEqual(bounds.first?.coordinates, { latitude: 45, longitude: 4 });
    const single = await findRailwayMilestoneBounds(
      source,
      new RailwaySectionId("893000", 2),
    );
    assert.equal(single.first, single.last);
    assert.deepEqual(
      await findRailwayMilestoneBounds(
        source,
        new RailwaySectionId("893000", 3),
      ),
      { first: undefined, last: undefined },
    );
    database.exec(
      "UPDATE kilometric_points SET latitude = 100 WHERE rg_troncon = 2",
    );
    await assert.rejects(
      findRailwayMilestoneBounds(source, new RailwaySectionId("893000", 2)),
    );
  } finally {
    database.close();
  }
});
