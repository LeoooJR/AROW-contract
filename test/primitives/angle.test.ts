import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import {
  normalizeDegrees,
  normalizeLongitude,
} from "../../src/typescript/geography/angle.ts";

each([
  [0, 0],
  [-0, 0],
  [360, 0],
  [-360, 0],
  [720, 0],
  [-30, 330],
  [390, 30],
  [12.5, 12.5],
  [-12.5, 347.5],
] as const)(
  "normalizes %s degrees to %s",
  /** Verify that the implementation normalizes. */ function verifyNormalizes(
    degrees: 0 | 360 | -360 | 720 | -30 | 390 | 12.5 | -12.5,
    expected: 0 | 30 | 330 | 12.5 | 347.5,
  ): void {
    assert.equal(normalizeDegrees(degrees), expected);
  },
);

each([NaN, Infinity, -Infinity])(
  "preserves NaN output for nonfinite input %s",
  /** Verify that the implementation preserves NaN output for nonfinite input. */ function verifyPreservesNaNOutputForNonfiniteInput(
    degrees: number,
  ): void {
    assert.ok(Number.isNaN(normalizeDegrees(degrees)));
  },
);

each([
  [-180, -180],
  [180, 180],
  [4.85933, 4.85933],
  [181, -179],
  [-181, 179],
  [540, -180],
  [-540, -180],
])(
  "normalizes longitude %s to %s",
  /** Verify that the implementation normalizes longitude. */ function verifyNormalizesLongitude(
    longitude: number,
    expected: number,
  ): void {
    assert.equal(normalizeLongitude(longitude), expected);
  },
);
