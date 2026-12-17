import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import {
  milestoneVisibilityClassForPosition,
  isMilestoneVisibilityClass,
} from "../../src/typescript/reference/milestone-visibility-class.ts";

each([
  [0, 0],
  [1, 3],
  [99, 3],
  [100, 2],
  [499, 3],
  [500, 1],
  [501, 3],
  [900, 2],
  [999, 3],
  [1000, 0],
  [1500, 1],
  [136772, 3],
] as const)("assigns visibility class %i → %i", (position, expected) => {
  assert.equal(milestoneVisibilityClassForPosition(position), expected);
});

each([undefined, null, -1, 4, 1.5, "0", NaN, Infinity])(
  "rejects invalid class %p",
  (value) => assert.equal(isMilestoneVisibilityClass(value), false),
);
