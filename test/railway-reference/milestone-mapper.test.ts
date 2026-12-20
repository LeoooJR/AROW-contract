import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import { Milestone } from "../../src/typescript/domain/milestone.ts";
import {
  milestoneFromDatabaseRow,
  milestoneRowsToBounds,
} from "../../src/typescript/reference/milestone-mapper.ts";

const ROW = {
  code_ligne: "893000",
  label: "99+000",
  latitude: 45.74744,
  longitude: 4.85933,
  position_m: 99_000,
  position_in_section: 1,
  visibility_class: 0,
  rg_troncon: 2,
};

test("maps a validated row to a complete milestone without changing the row", /** Exercise the case where maps a validated row to a complete milestone without changing the row. */ function verifyMapsAValidatedRowToAComplete(): void {
  const row = Object.freeze({ ...ROW });
  const milestone = milestoneFromDatabaseRow(row, "lookup result");
  assert.ok(milestone instanceof Milestone);
  assert.equal(milestone.id.value, "893000:2:99000");
  assert.equal(milestone.label, "99+000");
  assert.equal(milestone.positionMeters, 99_000);
  assert.deepEqual(milestone.coordinates, {
    latitude: 45.74744,
    longitude: 4.85933,
  });
  assert.deepEqual(row, ROW);
});

each([
  null,
  { ...ROW, label: null },
  { ...ROW, label: "98+000" },
  { ...ROW, latitude: 100 },
  { ...ROW, code_ligne: "invalid" },
])(
  "rejects malformed rows with the caller's diagnostic context",
  /** Require rejection of malformed rows with the caller's diagnostic context. */ function verifyRejectsMalformedRowsWithTheCallerS(
    row,
  ): void {
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): Milestone =>
        milestoneFromDatabaseRow(row, "lookup result"),
      {
        message: new RegExp("Invalid milestone lookup result"),
      },
    );
  },
);

test("maps ordered endpoint rows through the same milestone conversion", /** Exercise the case where maps ordered endpoint rows through the same milestone conversion. */ function verifyMapsOrderedEndpointRowsThroughTheSame(): void {
  const bounds = milestoneRowsToBounds([
    ROW,
    { ...ROW, label: "100+000", position_m: 100_000, latitude: 46 },
  ]);
  assert.ok(bounds.first instanceof Milestone);
  assert.ok(bounds.last instanceof Milestone);
  assert.equal(bounds.first?.label, "99+000");
  assert.equal(bounds.last?.label, "100+000");
  assert.equal(bounds.last?.coordinates.latitude, 46);
});

test("preserves empty and single-point bounds", /** Verify that the implementation preserves empty and single-point bounds. */ function verifyPreservesEmptyAndSinglePointBounds(): void {
  assert.deepEqual(milestoneRowsToBounds([]), {
    first: undefined,
    last: undefined,
  });
  const single = milestoneRowsToBounds([ROW]);
  assert.ok(single.first instanceof Milestone);
  assert.equal(single.first, single.last);
});

test("reports invalid endpoint rows with section boundary context", /** Exercise the case where reports invalid endpoint rows with section boundary context. */ function verifyReportsInvalidEndpointRowsWithSectionBoundary(): void {
  assert.throws(
    /** Invoke the operation with the invalid input under test. */ (): import("../../src/typescript/domain/railway-milestone-bounds.ts").RailwayMilestoneBounds =>
      milestoneRowsToBounds([ROW, { ...ROW, longitude: 200 }]),
    { message: new RegExp("Invalid milestone section boundary") },
  );
});
