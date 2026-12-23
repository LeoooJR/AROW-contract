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
] as const)(
  "validates canonical railway code %p",
  /** Verify that the implementation validates canonical railway code. */ function verifyValidatesCanonicalRailwayCode(
    code: "001000" | 1000 | "1000" | "ABC000",
    expected: boolean,
  ): void {
    assert.equal(isCanonicalRailwayLineCode(code), expected);
  },
);

test("normalizes numeric codes without changing canonical strings", /** Verify that the implementation normalizes numeric codes without changing canonical strings. */ function verifyNormalizesNumericCodesWithoutChangingCanonicalStrings(): void {
  assert.equal(canonicalRailwayLineCode(1000), "001000");
  assert.equal(canonicalRailwayLineCode("001000"), "001000");
});

each([-1, 1.5, 1_000_000, "1000", "ABC000"])(
  "rejects invalid code %p",
  /** Require rejection of invalid code. */ function verifyRejectsInvalidCode(
    code: string | number,
  ): void {
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): string =>
        canonicalRailwayLineCode(code),
    );
  },
);
