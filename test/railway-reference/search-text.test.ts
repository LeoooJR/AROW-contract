import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import { normalizeSearchText } from "../../src/typescript/reference/search-text.ts";

each([
  ["  ÉVRY À LYON  ", "evry a lyon"],
  ["E\u0301vry", "evry"],
  ["PARIS", "paris"],
  ["\tLyon\n", "lyon"],
  ["", ""],
  ["   ", ""],
  [" 00123 ", "00123"],
  ["Saint-Étienne", "saint-etienne"],
] as const)(
  "normalizes search text %p",
  /** Verify that the implementation normalizes search text. */ function verifyNormalizesSearchText(
    value:
      | ""
      | "  ÉVRY À LYON  "
      | "Évry"
      | "PARIS"
      | "\tLyon\n"
      | "   "
      | " 00123 "
      | "Saint-Étienne",
    expected:
      | ""
      | "lyon"
      | "evry a lyon"
      | "evry"
      | "paris"
      | "00123"
      | "saint-etienne",
  ): void {
    assert.equal(normalizeSearchText(value), expected);
  },
);
