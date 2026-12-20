import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import type { GeographicBounds } from "../../src/typescript/geography/viewport.ts";
import {
  hasValidViewportBounds,
  normalizedViewportBounds,
} from "../../src/typescript/geography/viewport.ts";

each<readonly [GeographicBounds, boolean]>([
  [[4, 45, 5, 46], true],
  [[179, -1, -179, 1], true],
  [[-540, -90, 540, 90], true],
  [[4, 45, 4, 45], true],
  [[4, 46, 5, 45], false],
  [[4, -91, 5, 45], false],
  [[4, 45, 5, 91], false],
  [[NaN, 45, 5, 46], false],
  [[4, -Infinity, 5, 46], false],
  [[4, 45, Infinity, 46], false],
  [[4, 45, 5, NaN], false],
])(
  "validates viewport bounds %j as %s",
  /** Set up or exercise this case for the surrounding assertion. */ (
    bounds: GeographicBounds,
    expected: boolean,
  ): void => {
    assert.equal(hasValidViewportBounds(bounds), expected);
    if (!expected) assert.equal(normalizedViewportBounds(bounds), undefined);
  },
);

each<readonly [GeographicBounds, GeographicBounds]>([
  [
    [4.85933, 45, 5, 46],
    [4.85933, 45, 5, 46],
  ],
  [
    [179, -1, 181, 1],
    [179, -1, -179, 1],
  ],
  [
    [-540, -90, 540, 90],
    [-180, -90, 180, 90],
  ],
])(
  "normalizes viewport bounds %j to %j",
  /** Set up or exercise this case for the surrounding assertion. */ (
    bounds: GeographicBounds,
    expected: GeographicBounds,
  ): void => {
    assert.deepEqual(normalizedViewportBounds(bounds), expected);
  },
);
