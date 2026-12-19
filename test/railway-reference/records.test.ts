import assert from "node:assert/strict";
import { test, describe } from "node:test";
import { each } from "../cases.ts";

import {
  decodeKilometricPointDatabaseRow,
  decodeRailwaySectionDatabaseRow,
} from "../../src/typescript/reference/records.ts";

const MILESTONE = {
  code_ligne: "001000",
  label: "241+000",
  latitude: 45.74491,
  longitude: 4.86234,
  position_m: 241_000,
  position_in_section: 1,
  visibility_class: 0,
  rg_troncon: 1,
};

const SECTION = {
  code_ligne: "893000",
  has_geometry: 1,
  idgaia: "gaia-id",
  lib_ligne: "Ligne de test",
  milestone_count: 12,
  first_recorded_position_m: 499_752,
  last_recorded_position_m: 511_600,
  rg_troncon: 1,
  type_ligne: "Ligne",
} as const;

describe("railway reference database rows", () => {
  test("decodes milestones and ignores additional projected fields", () => {
    const row = decodeKilometricPointDatabaseRow(
      { ...MILESTONE, aggregate: 1 },
      "at row 0",
    );
    assert.deepEqual(row, MILESTONE);
    assert.equal(Object.isFrozen(row), true);
  });

  each([
    { ...MILESTONE, label: undefined },
    { ...MILESTONE, label: "240+000" },
    { ...MILESTONE, label: "241+00" },
    { ...MILESTONE, position_m: -1 },
    { ...MILESTONE, position_in_section: 0 },
    { ...MILESTONE, position_in_section: 1.5 },
    { ...MILESTONE, position_in_section: undefined },
    { ...MILESTONE, visibility_class: undefined },
    { ...MILESTONE, visibility_class: -1 },
    { ...MILESTONE, visibility_class: 4 },
    { ...MILESTONE, visibility_class: 0.5 },
    { ...MILESTONE, position_m: 240_000 },
    { ...MILESTONE, latitude: 91 },
    { ...MILESTONE, longitude: -181 },
  ])("rejects malformed milestone %#", (value) => {
    assert.throws(() => decodeKilometricPointDatabaseRow(value, "at row 0"), {
      message: new RegExp("Invalid milestone at row 0"),
    });
  });

  test("decodes geometric and fallback sections", () => {
    assert.deepEqual(
      decodeRailwaySectionDatabaseRow({ ...SECTION, aggregate: 1 }, "at row 0"),
      SECTION,
    );
    assert.partialDeepStrictEqual(
      decodeRailwaySectionDatabaseRow(
        {
          code_ligne: "008000",
          has_geometry: 0,
          idgaia: null,
          lib_ligne: "Ligne 008000",
          milestone_count: 0,
          first_recorded_position_m: null,
          last_recorded_position_m: null,
          rg_troncon: 1,
          type_ligne: null,
        },
        "at row 1",
      ),
      { has_geometry: 0, idgaia: null },
    );
  });

  each([
    { ...SECTION, idgaia: null },
    { ...SECTION, has_geometry: 0, idgaia: null },
    { ...SECTION, lib_ligne: "" },
    { ...SECTION, milestone_count: -1 },
    { ...SECTION, milestone_count: 1.5 },
    { ...SECTION, milestone_count: undefined },
    { ...SECTION, first_recorded_position_m: undefined },
    { ...SECTION, first_recorded_position_m: null },
    { ...SECTION, last_recorded_position_m: null },
    { ...SECTION, first_recorded_position_m: -1 },
    { ...SECTION, last_recorded_position_m: 1 },
    { ...SECTION, milestone_count: 0 },
    { ...SECTION, milestone_count: 1 },
  ])("rejects malformed section %#", (value) => {
    assert.throws(() => decodeRailwaySectionDatabaseRow(value, "at row 0"), {
      message: new RegExp("Invalid railway section at row 0"),
    });
  });
});
