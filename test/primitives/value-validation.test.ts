import assert from "node:assert/strict";
import { test, describe } from "node:test";

import {
  isFiniteNumberInRange,
  isLatitude,
  isLongitude,
  isNonEmptyString,
  isPositiveInteger,
  isRecord,
  isString,
  isUnsignedInteger,
} from "../../src/typescript/value-validation.ts";

describe("value validation", () => {
  test("distinguishes records, arrays, and strings", () => {
    assert.equal(isRecord({ value: 1 }), true);
    assert.equal(isRecord([]), false);
    assert.equal(isRecord(null), false);
    assert.equal(isString("railway"), true);
    assert.equal(isString(893000), false);
    assert.equal(isNonEmptyString("railway"), true);
    assert.equal(isNonEmptyString(""), false);
  });

  test("requires text beyond ECMAScript whitespace", () => {
    assert.equal(isNonEmptyString(" \t\n\u00a0\u3000\ufeff"), false);
    assert.equal(isNonEmptyString(" \u00a0railway\t "), true);
    assert.equal(isNonEmptyString("\u0085"), true);
  });

  test("validates integer signs", () => {
    assert.equal(isUnsignedInteger(0), true);
    assert.equal(isUnsignedInteger(1), true);
    assert.equal(isUnsignedInteger(-1), false);
    assert.equal(isUnsignedInteger(1.5), false);
    assert.equal(isUnsignedInteger(Number.POSITIVE_INFINITY), false);
    assert.equal(isPositiveInteger(1), true);
    assert.equal(isPositiveInteger(0), false);
    assert.equal(isPositiveInteger(1.5), false);
  });

  test("validates finite inclusive coordinate ranges", () => {
    assert.equal(isFiniteNumberInRange(-90, -90, 90), true);
    assert.equal(isFiniteNumberInRange(90, -90, 90), true);
    assert.equal(isFiniteNumberInRange(91, -90, 90), false);
    assert.equal(isFiniteNumberInRange(Number.NaN, -90, 90), false);
    assert.equal(isLatitude(-90), true);
    assert.equal(isLatitude(90), true);
    assert.equal(isLatitude(-90.1), false);
    assert.equal(isLatitude(Number.NaN), false);
    assert.equal(isLongitude(-180), true);
    assert.equal(isLongitude(180), true);
    assert.equal(isLongitude(180.1), false);
    assert.equal(isLongitude(Number.NEGATIVE_INFINITY), false);
  });
});
