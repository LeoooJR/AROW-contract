import assert from "node:assert/strict";
import { test, beforeEach, afterEach } from "node:test";
import { each } from "../cases.ts";

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { validateImportedMilestones } from "../../src/preparation/import/asset-consistency.ts";
import type { Milestone } from "../../src/preparation/import/types.ts";

const POINTS: readonly Milestone[] = [
  {
    code: "001000",
    rank: 1,
    positionMeters: 100,
    label: "000+100",
    latitude: 48,
    longitude: 2,
  },
  {
    code: "001000",
    rank: 1,
    positionMeters: 200,
    label: "0+200",
    latitude: 49,
    longitude: 3,
  },
];

let directory: string;
let path: string;

beforeEach(
  /** Set up or exercise this case for the surrounding assertion. */ (): void => {
    directory = mkdtempSync(join(tmpdir(), "arow-source-consistency-"));
    path = join(directory, "reference.sqlite");
    const database = new DatabaseSync(path);
    try {
      database.exec(
        "CREATE TABLE kilometric_points(code_ligne TEXT, rg_troncon INTEGER, position_m INTEGER, label TEXT, latitude REAL, longitude REAL)",
      );
      const insert = database.prepare(
        "INSERT INTO kilometric_points VALUES (?, ?, ?, ?, ?, ?)",
      );
      for (const point of POINTS)
        insert.run(
          point.code,
          point.rank,
          point.positionMeters,
          point.label,
          point.latitude,
          point.longitude,
        );
    } finally {
      database.close();
    }
  },
);

afterEach(
  /** Set up or exercise this case for the surrounding assertion. */ (): void =>
    rmSync(directory, { recursive: true, force: true }),
);

test("compares SQLite directly with accepted CSV identities, labels and coordinates", /** Exercise the case where compares SQLite directly with accepted CSV identities, labels and coordinates. */ function verifyComparesSQLiteDirectlyWithAcceptedCSVIdentities(): void {
  assert.doesNotThrow(
    /** Invoke the operation with the accepted input under test. */ (): void =>
      validateImportedMilestones(path, [...POINTS].reverse()),
  );
});

each([
  [
    "latitude",
    "UPDATE kilometric_points SET latitude = 47 WHERE position_m = 100",
    "disagrees with accepted CSV milestone",
  ],
  [
    "longitude",
    "UPDATE kilometric_points SET longitude = 4 WHERE position_m = 100",
    "disagrees with accepted CSV milestone",
  ],
  [
    "label padding",
    "UPDATE kilometric_points SET label = '0+100' WHERE position_m = 100",
    "disagrees with accepted CSV milestone",
  ],
  [
    "identity",
    "UPDATE kilometric_points SET rg_troncon = 2 WHERE position_m = 100",
    "disagrees with accepted CSV milestone",
  ],
  [
    "missing point",
    "DELETE FROM kilometric_points WHERE position_m = 100",
    "different point counts",
  ],
  [
    "extra point",
    "INSERT INTO kilometric_points VALUES ('001000', 1, 300, '0+300', 48, 2)",
    "disagrees with accepted CSV milestone",
  ],
])(
  "rejects an inconsistent %s",
  /** Require rejection of an inconsistent. */ function verifyRejectsAnInconsistent(
    _description: string,
    sql: string,
    message: string,
  ): void {
    const database = new DatabaseSync(path);
    try {
      database.exec(sql);
    } finally {
      database.close();
    }
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): void =>
        validateImportedMilestones(path, POINTS),
      message,
    );
  },
);

test("rejects duplicate identities in accepted records", /** Require rejection of duplicate identities in accepted records. */ function verifyRejectsDuplicateIdentitiesInAcceptedRecords(): void {
  assert.throws(
    /** Invoke the operation with the invalid input under test. */ (): void =>
      validateImportedMilestones(path, [...POINTS, POINTS[0]]),
    { message: new RegExp("duplicate identities") },
  );
});
