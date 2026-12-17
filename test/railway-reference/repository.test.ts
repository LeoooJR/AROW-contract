import assert from "node:assert/strict";
import { test, mock, describe } from "node:test";

import { RailwaySectionId } from "../../src/typescript/domain/railway-section-id.ts";
import { MilestoneId } from "../../src/typescript/domain/milestone-id.ts";
import { Milestone } from "../../src/typescript/domain/milestone.ts";

import {
  findMilestone,
  findVisibleMilestones,
  loadSearchableRailways,
} from "../../src/typescript/reference/repository.ts";
import {
  FIND_MILESTONE_QUERY,
  LOAD_SEARCHABLE_RAILWAYS_QUERY,
} from "../../src/typescript/reference/queries.ts";

const MILESTONE_RECORD = {
  code_ligne: "893000",
  label: "509+000",
  latitude: 45.74744,
  longitude: 4.85933,
  position_m: 509_000,
  position_in_section: 10,
  visibility_class: 0,
  rg_troncon: 1,
};

const SECTION_RECORD = {
  code_ligne: "893000",
  has_geometry: 1,
  idgaia: "gaia-id",
  lib_ligne: "Ligne de Collonges-Fontaines à Lyon-Guillotière",
  milestone_count: 12,
  maximum_label: "509+000",
  maximum_position_m: 509_000,
  minimum_label: "499+000",
  minimum_position_m: 499_000,
  first_recorded_position_m: 499_000,
  last_recorded_position_m: 509_000,
  rg_troncon: 1,
  type_ligne: "Ligne",
};

describe("railway reference database", () => {
  test("rejects malformed viewport rows and preserves query failures", async () => {
    const bounds = [4, 45, 5, 46] as const;
    await assert.rejects(
      findVisibleMilestones(
        {
          getAllAsync: mock.fn(async () => [
            { ...MILESTONE_RECORD, latitude: 91 },
          ]),
        },
        bounds,
        [0, 1, 2],
      ),
      { message: new RegExp("visible map point") },
    );
    const error = new Error("database unavailable");
    await assert.rejects(
      findVisibleMilestones(
        {
          getAllAsync: mock.fn(async () => {
            throw error;
          }),
        },
        bounds,
        [0, 1, 2],
      ),
      (actual) => actual === error,
    );
  });
  test("executes and converts searchable railway loading", async () => {
    const getAllAsync = mock.fn(async () => [SECTION_RECORD]);
    const railways = await loadSearchableRailways({ getAllAsync });

    assert.equal(railways[0]?.code, "893000");
    assert.deepEqual(getAllAsync.mock.calls[0]?.arguments, [
      LOAD_SEARCHABLE_RAILWAYS_QUERY,
    ]);
  });

  test("rejects malformed searchable railway rows with their row index", async () => {
    await assert.rejects(
      loadSearchableRailways({
        getAllAsync: mock.fn(async () => [
          SECTION_RECORD,
          { ...SECTION_RECORD, minimum_position_m: -1 },
        ]),
      }),
      { message: new RegExp("Invalid searchable railway section at row 1") },
    );
  });

  test("binds the exact composite milestone lookup", async () => {
    const getFirstAsync = mock.fn(async () => MILESTONE_RECORD);
    const milestone = await findMilestone(
      { getFirstAsync },
      new MilestoneId(new RailwaySectionId("893000", 1), 509_000),
    );

    assert.ok(milestone instanceof Milestone);
    assert.deepEqual(getFirstAsync.mock.calls[0]?.arguments, [
      FIND_MILESTONE_QUERY,
      "893000",
      1,
      509_000,
    ]);
  });

  test("returns undefined for an unavailable exact point", async () => {
    assert.equal(
      await findMilestone(
        { getFirstAsync: mock.fn(async () => null) },
        new MilestoneId(new RailwaySectionId("893000", 1), 508_500),
      ),
      undefined,
    );
  });

  test("rejects malformed query rows with their adapter context", async () => {
    await assert.rejects(
      findMilestone(
        { getFirstAsync: async () => ({ ...MILESTONE_RECORD, label: null }) },
        new MilestoneId(new RailwaySectionId("893000", 1), 509_000),
      ),
      /Invalid milestone lookup result/,
    );
  });
});
