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

describe("railway search", () => {
  each([
    ["", false],
    [" ", false],
    ["l", false],
    ["ly", true],
    ["é", false],
    ["1", true],
  ] as const)("reports whether query %p can be searched", (query, ready) => {
    assert.equal(isRailwayQueryReady(query), ready);
  });

  test("searches accent-insensitive names and code prefixes with a result cap", () => {
    const railways = Array.from({ length: 25 }, (_, index) =>
      createRailway(
        `893${String(index).padStart(3, "0")}`,
        `Ligne de Lyón numéro ${index}`,
      ),
    );

    assert.deepEqual(searchRailways(railways, "l"), []);
    assert.equal(searchRailways(railways, "LYON").length, 20);
    assert.equal(searchRailways(railways, "8930", 3).length, 3);
  });

  test("ranks name prefixes before substrings", () => {
    const railways = [
      createRailway("001000", "Grande ligne de Lyon"),
      createRailway("002000", "Lyon à Grenoble"),
    ];

    assert.deepEqual(
      searchRailways(railways, "lyon").map((line) => line.code),
      ["002000", "001000"],
    );
  });

  each(["lyon", "  LYÓN  ", "lyo\u0301n"])(
    "preserves stable name ties and original objects for query %p",
    (query) => {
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

  test("keeps code ordering independent of names and respects zero results", () => {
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

test("offers optional non-mutating French name and code sorts", () => {
  const accented = createRailway("001000", "Épinay");
  const later = createRailway("000100", "Lyon");
  const tied = createRailway("999000", "Épinay");
  const rows = Object.freeze([later, accented, tied]);
  assert.deepEqual(
    sortRailwaysByName(rows).map(({ code }) => code),
    ["001000", "999000", "000100"],
  );
  assert.deepEqual(
    sortRailwaysByCode(rows).map(({ code }) => code),
    ["000100", "001000", "999000"],
  );
  assert.equal(rows[0], later);
});
