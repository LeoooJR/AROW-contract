import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import {
  isKilometricPosition,
  isMilestoneLabelForPosition,
  parseMilestoneLabel,
} from "../../src/typescript/domain/kilometric-position.ts";

test("parses canonical milestone labels", () => {
  assert.deepEqual(parseMilestoneLabel("241+007"), {
    kilometer: "241",
    metric: "007",
    positionMeters: 241_007,
  });
  assert.equal(parseMilestoneLabel("D+000"), undefined);
  assert.equal(parseMilestoneLabel("241+07"), undefined);
});

each([
  ["001+000", 1_000, true],
  ["0+000", 0, true],
  ["509+000", 509_000, true],
  ["509+000", 508_000, false],
  ["509+00", 509_000, false],
  ["D+000", 0, false],
  ["0+000", -1, false],
] as const)(
  "compares label %s with position %s",
  (label, position, expected) => {
    assert.equal(isMilestoneLabelForPosition(label, position), expected);
  },
);

test("accepts zero and rejects negative PK positions", () => {
  assert.equal(isKilometricPosition(0), true);
  assert.equal(isKilometricPosition(-1), false);
});
