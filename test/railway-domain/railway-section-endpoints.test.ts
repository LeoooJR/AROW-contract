import assert from "node:assert/strict";
import { test, describe } from "node:test";
import { each } from "../cases.ts";

import { areValidRecordedSectionEndpoints } from "../../src/typescript/domain/railway-section-endpoints.ts";

describe("recorded section endpoints", /** Exercise recorded section endpoints across its supported and rejected inputs. */ function registerRecordedSectionEndpoints(): void {
  each([
    [0, null, null],
    [1, 0, 0],
    [1, 136_772, 136_772],
    [2, 0, 1_000],
    [14, 136_772, 137_980],
    [2, 1_000, 1_000],
  ])(
    "accepts count %s with endpoints %s and %s",
    /** Require support for count. */ function verifyAcceptsCount(
      count: number | null,
      first: number | null,
      last: number | null,
    ): void {
      assert.equal(
        areValidRecordedSectionEndpoints([first, last], count),
        true,
      );
    },
  );

  each([
    [0, undefined, undefined],
    [0, null, 0],
    [0, 0, null],
    [0, 0, 0],
    [1, null, null],
    [1, 0, 1_000],
    [2, null, 1_000],
    [2, 0, undefined],
    [2, "000+000", 1_000],
    [2, 0, "001+000"],
    [2, -1, 1_000],
    [2, 0, 1.5],
    [2, NaN, 1_000],
    [2, 0, Infinity],
    [2, 1_000, 0],
    [-1, null, null],
    [1.5, 0, 1_000],
  ])(
    "rejects count %s with endpoints %s and %s",
    /** Require rejection of count. */ function verifyRejectsCount(
      count: string | number | null | undefined,
      first: string | number | null | undefined,
      last: string | number | null | undefined,
    ): void {
      assert.equal(
        areValidRecordedSectionEndpoints([first, last], count),
        false,
      );
    },
  );
});
