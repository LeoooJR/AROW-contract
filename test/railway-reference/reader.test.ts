import assert from "node:assert/strict";
import { test, mock } from "node:test";

import { RailwaySectionId } from "../../src/domain/railway-section-id.ts";
import { MilestoneId } from "../../src/domain/milestone-id.ts";
import {
  readMilestoneRow,
  readRailwayMilestoneBoundRows,
  readSearchableRailwayRows,
} from "../../src/reference/reader.ts";
import {
  FIND_MILESTONE_QUERY,
  FIND_RAILWAY_MILESTONE_BOUNDS_QUERY,
  LOAD_SEARCHABLE_RAILWAYS_QUERY,
} from "../../src/reference/queries.ts";

const section = new RailwaySectionId("893000", 2);
const lookup = new MilestoneId(section, 509_000);

test("returns searchable rows unchanged without validating or assembling them", async () => {
  const rows = [{ unrecognised: true }, null];
  const getAllAsync = mock.fn(async () => rows);

  assert.equal(await readSearchableRailwayRows({ getAllAsync }), rows);
  assert.deepEqual(getAllAsync.mock.calls[0]?.arguments, [
    LOAD_SEARCHABLE_RAILWAYS_QUERY,
  ]);
});

test("binds the exact point identity and returns the raw row unchanged", async () => {
  const row = { unrecognised: true };
  const getFirstAsync = mock.fn(async () => row);

  assert.equal(await readMilestoneRow({ getFirstAsync }, lookup), row);
  assert.deepEqual(getFirstAsync.mock.calls[0]?.arguments, [
    FIND_MILESTONE_QUERY,
    "893000",
    2,
    509_000,
  ]);
});

test("preserves null when no exact point exists", async () => {
  assert.equal(
    await readMilestoneRow(
      { getFirstAsync: mock.fn(async () => null) },
      lookup,
    ),
    null,
  );
});

test("binds the section once and preserves endpoint row order", async () => {
  const rows = [{ position_m: 99_000 }, { position_m: 100_000 }];
  const getAllAsync = mock.fn(async () => rows);

  assert.equal(
    await readRailwayMilestoneBoundRows({ getAllAsync }, section),
    rows,
  );
  assert.deepEqual(getAllAsync.mock.calls[0]?.arguments, [
    FIND_RAILWAY_MILESTONE_BOUNDS_QUERY,
    "893000",
    2,
  ]);
});

test("preserves empty collection results", async () => {
  const rows: unknown[] = [];
  const database = { getAllAsync: mock.fn(async () => rows) };
  assert.equal(await readSearchableRailwayRows(database), rows);
  assert.equal(await readRailwayMilestoneBoundRows(database, section), rows);
});

test("propagates query failures without replacing the database error", async () => {
  const error = new Error("database unavailable");
  const database = {
    getAllAsync: mock.fn(async () => {
      throw error;
    }),
    getFirstAsync: mock.fn(async () => {
      throw error;
    }),
  };
  await assert.rejects(
    readSearchableRailwayRows(database),
    (actual) => actual === error,
  );
  await assert.rejects(
    readMilestoneRow(database, lookup),
    (actual) => actual === error,
  );
  await assert.rejects(
    readRailwayMilestoneBoundRows(database, section),
    (actual) => actual === error,
  );
});
