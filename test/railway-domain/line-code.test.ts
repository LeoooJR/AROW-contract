import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import {
  canonicalRailwayLineCode,
  isCanonicalRailwayLineCode,
} from "../../src/typescript/domain/line-code.ts";

each([
  ["001000", true],
  ["1000", false],
  [1000, false],
  ["ABC000", false],
] as const)("validates canonical railway code %p", (code, expected) => {
  assert.equal(isCanonicalRailwayLineCode(code), expected);
});

test("normalizes numeric codes without changing canonical strings", () => {
  assert.equal(canonicalRailwayLineCode(1000), "001000");
  assert.equal(canonicalRailwayLineCode("001000"), "001000");
});

each([-1, 1.5, 1_000_000, "1000", "ABC000"])(
  "rejects invalid code %p",
  (code) => {
    assert.throws(() => canonicalRailwayLineCode(code));
  },
);
