import assert from "node:assert/strict";
import { test, describe } from "node:test";
import { each } from "../cases.ts";

import { Railway } from "../../src/typescript/domain/railway.ts";

import {
  isRailwayQueryReady,
  searchRailways,
  sortRailwaysByCode,
  sortRailwaysByName,
} from "../../src/typescript/reference/railway-search.ts";

/** Prepare the create railway used by the surrounding test cases. */
function createRailway(code: string, name: string): Railway {
  return new Railway({
    code,
    name,
    sections: [
      {
        geometry: { status: "absent" },
        milestoneRange: {
          maximumLabel: "509+000",
          maximumPositionMeters: 509_000,
          minimumLabel: "508+000",
          minimumPositionMeters: 508_000,
        },
        sectionRank: 1,
      },
    ],
  });
}

describe("railway search", /** Exercise railway search across its supported and rejected inputs. */ function registerRailwaySearch(): void {
  each([
    ["", false],
    [" ", false],
    ["l", false],
    ["ly", true],
    ["é", false],
    ["1", true],
  ] as const)(
    "reports whether query %p can be searched",
    /** Exercise the case where reports whether query. */ function verifyReportsWhetherQuery(
      query: "" | "1" | " " | "l" | "ly" | "é",
      ready: boolean,
    ): void {
      assert.equal(isRailwayQueryReady(query), ready);
    },
  );

  test("searches accent-insensitive names and code prefixes with a result cap", /** Exercise the case where searches accent-insensitive names and code prefixes with a result cap. */ function verifySearchesAccentInsensitiveNamesAndCodePrefixes(): void {
    const railways = Array.from(
      { length: 25 },
      /** Set up or exercise this case for the surrounding assertion. */ (
        _: unknown,
        index: number,
      ): Railway =>
        createRailway(
          `893${String(index).padStart(3, "0")}`,
          `Ligne de Lyón numéro ${index}`,
        ),
    );

    assert.deepEqual(searchRailways(railways, "l"), []);
    assert.equal(searchRailways(railways, "LYON").length, 20);
    assert.equal(searchRailways(railways, "8930", 3).length, 3);
  });

  test("ranks name prefixes before substrings", /** Exercise the case where ranks name prefixes before substrings. */ function verifyRanksNamePrefixesBeforeSubstrings(): void {
    const railways = [
      createRailway("001000", "Grande ligne de Lyon"),
      createRailway("002000", "Lyon à Grenoble"),
    ];

    assert.deepEqual(
      searchRailways(railways, "lyon").map(
        /** Convert fixture values to the comparison shape used by this test. */ (
          line: Railway,
        ): string => line.code,
      ),
      ["002000", "001000"],
    );
  });

  each(["lyon", "  LYÓN  ", "lyo\u0301n"])(
    "preserves stable name ties and original objects for query %p",
    /** Verify that the implementation preserves stable name ties and original objects for query. */ function verifyPreservesStableNameTiesAndOriginalObjects(
      query: string,
    ): void {
      const first = createRailway("003000", "Lyon à Grenoble");
      const substring = createRailway("002000", "Grande ligne de Lyon");
      const tied = createRailway("001000", "Lyon à Grenoble");
      const railways = Object.freeze([first, substring, tied]);

      const matches = searchRailways(railways, query);

      assert.deepEqual(matches, [first, tied, substring]);
      assert.equal(matches[0], first);
      assert.equal(matches[1], tied);
      assert.deepEqual(railways, [first, substring, tied]);
    },
  );

  test("keeps code ordering independent of names and respects zero results", /** Exercise the case where keeps code ordering independent of names and respects zero results. */ function verifyKeepsCodeOrderingIndependentOfNamesAnd(): void {
    const first = createRailway("003000", "Lyon");
    const second = createRailway("001000", "Paris");
    const railways = Object.freeze([first, second]);

    assert.deepEqual(searchRailways(railways, "00"), [second, first]);
    assert.deepEqual(searchRailways(railways, "00", 0), []);
    assert.deepEqual(searchRailways(railways, "lyon", 0), []);
    assert.deepEqual(searchRailways(railways, "Marseille"), []);
    assert.deepEqual(railways, [first, second]);
  });
});

test("offers optional non-mutating French name and code sorts", /** Exercise the case where offers optional non-mutating French name and code sorts. */ function verifyOffersOptionalNonMutatingFrenchNameAnd(): void {
  const accented = createRailway("001000", "Épinay");
  const later = createRailway("000100", "Lyon");
  const tied = createRailway("999000", "Épinay");
  const rows = Object.freeze([later, accented, tied]);
  assert.deepEqual(
    sortRailwaysByName(rows).map(
      /** Convert fixture values to the comparison shape used by this test. */ ({
        code,
      }: Railway): string => code,
    ),
    ["001000", "999000", "000100"],
  );
  assert.deepEqual(
    sortRailwaysByCode(rows).map(
      /** Convert fixture values to the comparison shape used by this test. */ ({
        code,
      }: Railway): string => code,
    ),
    ["000100", "001000", "999000"],
  );
  assert.equal(rows[0], later);
});
