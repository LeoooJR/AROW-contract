import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import {
  isRailwaySectionRank,
  RailwaySectionId,
} from "../../src/typescript/domain/railway-section-id.ts";

test("builds canonical section identity", /** Exercise the case where builds canonical section identity. */ function verifyBuildsCanonicalSectionIdentity(): void {
  const id = new RailwaySectionId(1000, 2);
  assert.equal(id.lineCode, "001000");
  assert.equal(id.sectionRank, 2);
  assert.equal(id.value, "001000:2");
  const equivalent = new RailwaySectionId("001000", 2);
  assert.notEqual(equivalent, id);
  assert.equal(equivalent.value, id.value);
});

each([0, -1, 1.5, NaN, Infinity])(
  "rejects invalid section rank %p",
  /** Require rejection of invalid section rank. */ function verifyRejectsInvalidSectionRank(
    rank: number,
  ): void {
    assert.equal(isRailwaySectionRank(rank), false);
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): RailwaySectionId =>
        new RailwaySectionId("001000", rank),
      {
        message: new RegExp("Railway section rank must be a positive integer"),
      },
    );
  },
);

test("accepts positive integer ranks", /** Require support for positive integer ranks. */ function verifyAcceptsPositiveIntegerRanks(): void {
  assert.equal(isRailwaySectionRank(1), true);
});

test("rejects noncanonical string line codes", /** Require rejection of noncanonical string line codes. */ function verifyRejectsNoncanonicalStringLineCodes(): void {
  assert.throws(
    /** Invoke the operation with the invalid input under test. */ (): RailwaySectionId =>
      new RailwaySectionId("1000", 1),
  );
});
