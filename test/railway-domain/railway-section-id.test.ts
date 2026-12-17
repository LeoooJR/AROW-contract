import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import {
  isRailwaySectionRank,
  RailwaySectionId,
} from "../../src/typescript/domain/railway-section-id.ts";

test("builds canonical section identity", () => {
  const id = new RailwaySectionId(1000, 2);
  assert.equal(id.lineCode, "001000");
  assert.equal(id.sectionRank, 2);
  assert.equal(id.value, "001000:2");
  const equivalent = new RailwaySectionId("001000", 2);
  assert.notEqual(equivalent, id);
  assert.equal(equivalent.value, id.value);
});

each([0, -1, 1.5, NaN, Infinity])("rejects invalid section rank %p", (rank) => {
  assert.equal(isRailwaySectionRank(rank), false);
  assert.throws(() => new RailwaySectionId("001000", rank), {
    message: new RegExp("Railway section rank must be a positive integer"),
  });
});

test("accepts positive integer ranks", () => {
  assert.equal(isRailwaySectionRank(1), true);
});

test("rejects noncanonical string line codes", () => {
  assert.throws(() => new RailwaySectionId("1000", 1));
});
