import assert from "node:assert/strict";
import { test, describe } from "node:test";
import { each } from "../cases.ts";

import { sortRailwaysByName } from "../../src/typescript/reference/railway-search.ts";
import { Railway } from "../../src/typescript/domain/railway.ts";

import { searchableSectionRowsToRailways } from "../../src/typescript/reference/railway-mapper.ts";

const BASE_ROW = {
  code_ligne: "893000",
  has_geometry: 1,
  idgaia: "gaia-id",
  lib_ligne: "Ligne de Collonges-Fontaines à Lyon-Guillotière",
  milestone_count: 4,
  maximum_label: "511+000",
  maximum_position_m: 511_000,
  minimum_label: "508+000",
  minimum_position_m: 508_000,
  first_recorded_position_m: 508_000,
  last_recorded_position_m: 511_000,
  rg_troncon: 2,
  type_ligne: "Ligne",
} as const;

/** Prepare the row used by the surrounding test cases. */
function row(overrides: Partial<Record<keyof typeof BASE_ROW, unknown>> = {}) {
  return {
    ...BASE_ROW,
    first_recorded_position_m:
      overrides.minimum_position_m ?? BASE_ROW.minimum_position_m,
    last_recorded_position_m:
      overrides.maximum_position_m ?? BASE_ROW.maximum_position_m,
    ...overrides,
  };
}

describe("railway assembly", /** Exercise railway assembly across its supported and rejected inputs. */ function registerRailwayAssembly(): void {
  test("assembles rows in first-seen line order and sorts sections by rank", /** Verify that the implementation assembles rows in first-seen line order and sorts sections by rank. */ function verifyAssemblesRowsInFirstSeenLineOrder(): void {
    const railways = searchableSectionRowsToRailways([
      row(),
      row({
        maximum_label: "509+000",
        maximum_position_m: 509_000,
        minimum_label: "499+000",
        minimum_position_m: 499_000,
        rg_troncon: 1,
      }),
      row({
        code_ligne: "008000",
        lib_ligne: "Ligne A",
        maximum_label: "1+100",
        maximum_position_m: 1_100,
        minimum_label: "1+100",
        minimum_position_m: 1_100,
        rg_troncon: 1,
      }),
    ]);

    assert.deepEqual(
      railways.map(
        /** Convert fixture values to the comparison shape used by this test. */ ({
          code,
        }: Railway): string => code,
      ),
      ["893000", "008000"],
    );
    assert.deepEqual(
      sortRailwaysByName(railways).map(
        /** Convert fixture values to the comparison shape used by this test. */ (
          railway: Railway,
        ): string => railway.name,
      ),
      ["Ligne A", "Ligne de Collonges-Fontaines à Lyon-Guillotière"],
    );

    const railway = railways.find(
      /** Set up or exercise this case for the surrounding assertion. */ ({
        code,
      }: Railway): boolean => code === "893000",
    );
    assert.ok(railway instanceof Railway);
    assert.deepEqual(
      railway?.sections.map(
        /** Convert fixture values to the comparison shape used by this test. */ (
          section: import("../../src/typescript/domain/railway-section.ts").RailwaySection,
        ): number => section.sectionRank,
      ),
      [1, 2],
    );
    assert.equal(railway?.sections[0]?.railway, railway);
    assert.deepEqual(railway?.sections[1]?.geometry, {
      gaiaId: "gaia-id",
      railwayType: "Ligne",
      status: "present",
    });
    assert.deepEqual(railway?.sections[1]?.milestoneRange, {
      maximumLabel: "511+000",
      maximumPositionMeters: 511_000,
      minimumLabel: "508+000",
      minimumPositionMeters: 508_000,
    });
  });

  test("constructs sections with absent geometry", /** Exercise the case where constructs sections with absent geometry. */ function verifyConstructsSectionsWithAbsentGeometry(): void {
    const [railway] = searchableSectionRowsToRailways([
      row({
        code_ligne: "008000",
        has_geometry: 0,
        idgaia: null,
        lib_ligne: "Ligne 008000",
        maximum_label: "1+100",
        maximum_position_m: 1_100,
        minimum_label: "1+100",
        minimum_position_m: 1_100,
        first_recorded_position_m: 1100,
        last_recorded_position_m: 1100,
        rg_troncon: 1,
        type_ligne: null,
      }),
    ]);

    assert.deepEqual(railway?.sections[0]?.geometry, { status: "absent" });
    assert.deepEqual(railway?.sections[0]?.milestoneRange, {
      maximumLabel: "1+100",
      maximumPositionMeters: 1_100,
      minimumLabel: "1+100",
      minimumPositionMeters: 1_100,
    });
  });

  each([
    ["an invalid range", row({ minimum_position_m: -1 })],
    ["a mismatched minimum label", row({ minimum_label: "507+000" })],
    ["a mismatched maximum label", row({ maximum_label: "510+000" })],
    ["a malformed nonempty label", row({ minimum_label: "508+00" })],
    ["partial present geometry", row({ idgaia: null })],
    ["partial absent geometry", row({ has_geometry: 0, idgaia: null })],
  ])(
    "rejects %s with its row index",
    /** Require rejection of. */ function verifyRejects(
      _description,
      value,
    ): void {
      assert.throws(
        /** Invoke the operation with the invalid input under test. */ (): readonly Railway[] =>
          searchableSectionRowsToRailways([row({ rg_troncon: 1 }), value]),
        { message: new RegExp("Invalid searchable railway section at row 1") },
      );
    },
  );

  test("rejects line-name conflicts and duplicate section ranks", /** Require rejection of line-name conflicts and duplicate section ranks. */ function verifyRejectsLineNameConflictsAndDuplicateSection(): void {
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): readonly Railway[] =>
        searchableSectionRowsToRailways([
          row(),
          row({ lib_ligne: "Conflicting name", rg_troncon: 1 }),
        ]),
      { message: new RegExp("Conflicting names for railway line 893000") },
    );

    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): readonly Railway[] =>
        searchableSectionRowsToRailways([row(), row()]),
      {
        message: new RegExp("Railway 893000 contains duplicate section ranks"),
      },
    );
  });
});

test("uses stored endpoints and rejects contradictory compatibility aliases", /** Verify that the implementation uses stored endpoints and rejects contradictory compatibility aliases. */ function verifyUsesStoredEndpointsAndRejectsContradictoryCompatibility(): void {
  const contradictory = {
    ...BASE_ROW,
    minimum_position_m: 509_000,
    minimum_label: "509+000",
  };
  assert.throws(
    /** Invoke the operation with the invalid input under test. */ (): readonly Railway[] =>
      searchableSectionRowsToRailways([contradictory]),
    /Invalid searchable railway section at row 0/,
  );
  const { minimum_position_m, maximum_position_m, ...canonical } = BASE_ROW;
  const [railway] = searchableSectionRowsToRailways([canonical]);
  assert.equal(
    railway?.sections[0]?.milestoneRange?.minimumPositionMeters,
    minimum_position_m,
  );
  assert.equal(
    railway?.sections[0]?.milestoneRange?.maximumPositionMeters,
    maximum_position_m,
  );
});
