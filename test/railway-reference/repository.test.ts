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

describe("railway reference database", /** Exercise railway reference database across its supported and rejected inputs. */ (): void => {
  test("rejects malformed viewport rows and preserves query failures", /** Require rejection of malformed viewport rows and preserves query failures. */ async function verifyRejectsMalformedViewportRowsAndPreservesQuery(): Promise<void> {
    const bounds = [4, 45, 5, 46] as const;
    await assert.rejects(
      findVisibleMilestones(
        {
          getAllAsync: mock.fn(
            /** Supply a deterministic response for the caller under test. */ async (): Promise<
              {
                latitude: number;
                code_ligne: string;
                label: string;
                longitude: number;
                position_m: number;
                position_in_section: number;
                visibility_class: number;
                rg_troncon: number;
              }[]
            > => [{ ...MILESTONE_RECORD, latitude: 91 }],
          ),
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
          getAllAsync: mock.fn(
            /** Supply a deterministic response for the caller under test. */ async (): Promise<never> => {
              throw error;
            },
          ),
        },
        bounds,
        [0, 1, 2],
      ),
      /** Invoke the operation with the invalid input under test. */ (
        actual: unknown,
      ): boolean => actual === error,
    );
  });
  test("executes and converts searchable railway loading", /** Exercise the case where executes and converts searchable railway loading. */ async (): Promise<void> => {
    const getAllAsync = mock.fn(
      /** Supply a deterministic response for the caller under test. */ async () => [
        SECTION_RECORD,
      ],
    );
    const railways = await loadSearchableRailways({ getAllAsync });

    assert.equal(railways[0]?.code, "893000");
    assert.deepEqual(getAllAsync.mock.calls[0]?.arguments, [
      LOAD_SEARCHABLE_RAILWAYS_QUERY,
    ]);
  });

  test("rejects malformed searchable railway rows with their row index", /** Require rejection of malformed searchable railway rows with their row index. */ async function verifyRejectsMalformedSearchableRailwayRowsWithTheir(): Promise<void> {
    await assert.rejects(
      loadSearchableRailways({
        getAllAsync: mock.fn(
          /** Supply a deterministic response for the caller under test. */ async () => [
            SECTION_RECORD,
            { ...SECTION_RECORD, minimum_position_m: -1 },
          ],
        ),
      }),
      { message: new RegExp("Invalid searchable railway section at row 1") },
    );
  });

  test("binds the exact composite milestone lookup", /** Exercise the case where binds the exact composite milestone lookup. */ async (): Promise<void> => {
    const getFirstAsync = mock.fn(
      /** Supply a deterministic response for the caller under test. */ async (): Promise<{
        code_ligne: string;
        label: string;
        latitude: number;
        longitude: number;
        position_m: number;
        position_in_section: number;
        visibility_class: number;
        rg_troncon: number;
      }> => MILESTONE_RECORD,
    );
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

  test("returns undefined for an unavailable exact point", /** Verify that the implementation returns undefined for an unavailable exact point. */ async function verifyReturnsUndefinedForAnUnavailableExactPoint(): Promise<void> {
    assert.equal(
      await findMilestone(
        {
          getFirstAsync: mock.fn(
            /** Supply a deterministic response for the caller under test. */ async (): Promise<null> =>
              null,
          ),
        },
        new MilestoneId(new RailwaySectionId("893000", 1), 508_500),
      ),
      undefined,
    );
  });

  test("rejects malformed query rows with their adapter context", /** Require rejection of malformed query rows with their adapter context. */ async function verifyRejectsMalformedQueryRowsWithTheirAdapter(): Promise<void> {
    await assert.rejects(
      findMilestone(
        {
          getFirstAsync:
            /** Supply a deterministic response for the caller under test. */ async (): Promise<{
              label: null;
              code_ligne: string;
              latitude: number;
              longitude: number;
              position_m: number;
              position_in_section: number;
              visibility_class: number;
              rg_troncon: number;
            }> => ({ ...MILESTONE_RECORD, label: null }),
        },
        new MilestoneId(new RailwaySectionId("893000", 1), 509_000),
      ),
      /Invalid milestone lookup result/,
    );
  });
});
