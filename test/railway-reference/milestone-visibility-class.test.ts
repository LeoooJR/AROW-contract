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
] as const)(
  "assigns visibility class %i → %i",
  /** Exercise the case where assigns visibility class. */ function verifyAssignsVisibilityClass(
    position:
      0 | 1 | 1000 | 100 | 500 | 136772 | 99 | 499 | 501 | 900 | 999 | 1500,
    expected: 0 | 2 | 1 | 3,
  ): void {
    assert.equal(milestoneVisibilityClassForPosition(position), expected);
  },
);

each([undefined, null, -1, 4, 1.5, "0", NaN, Infinity])(
  "rejects invalid class %p",
  /** Require rejection of invalid class. */ (
    value: string | number | null | undefined,
  ): void => assert.equal(isMilestoneVisibilityClass(value), false),
);
