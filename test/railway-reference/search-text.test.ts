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
] as const)("normalizes search text %p", (value, expected) => {
  assert.equal(normalizeSearchText(value), expected);
});
