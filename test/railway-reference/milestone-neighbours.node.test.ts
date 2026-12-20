import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { each } from "../cases.ts";

import { DatabaseSync } from "node:sqlite";
import type { RailwayReferenceDatabase } from "../../src/typescript/reference/repository.ts";
import { MilestoneId } from "../../src/typescript/domain/milestone-id.ts";
import { RailwaySectionId } from "../../src/typescript/domain/railway-section-id.ts";
import { findMilestoneNeighbours } from "../../src/typescript/reference/repository.ts";
import {
  FIND_PREVIOUS_MILESTONE_QUERY,
  FIND_NEXT_MILESTONE_QUERY,
  FIND_CURRENT_MILESTONE_QUERY,
} from "../../src/typescript/reference/queries.ts";
import { milestoneRowsToNeighbours } from "../../src/typescript/reference/milestone-neighbours-mapper.ts";

const id = /** Supply a deterministic response for the caller under test. */ (
  position: number,
  rank: number = 1,
  code: string = "001000",
): MilestoneId => new MilestoneId(new RailwaySectionId(code, rank), position);

test("numeric adjacency skips gaps, isolates sections and lines, and counts only recorded PKs", /** Exercise the case where numeric adjacency skips gaps, isolates sections and lines, and counts only recorded PKs. */ async function verifyNumericAdjacencySkipsGapsIsolatesSectionsAnd(): Promise<void> {
  const database = new DatabaseSync(":memory:");
  database.exec(
    "CREATE TABLE kilometric_points (code_ligne TEXT, rg_troncon INTEGER, position_m INTEGER, label TEXT, latitude REAL, longitude REAL, position_in_section INTEGER, visibility_class INTEGER, PRIMARY KEY (code_ligne, rg_troncon, position_m))",
  );
  database.exec(
    "CREATE TABLE railway_sections (code_ligne TEXT, rg_troncon INTEGER, milestone_count INTEGER, PRIMARY KEY (code_ligne, rg_troncon))",
  );
  database.exec(
    "INSERT INTO railway_sections VALUES ('001000',1,3), ('001000',2,1), ('002000',1,1)",
  );
  database.exec(`INSERT INTO kilometric_points VALUES
    ('001000',1,99000,'99+000',45,4,1,0),
    ('001000',1,100000,'100+000',46,5,2,0),
    ('001000',1,150000,'150+000',47,6,3,0),
    ('001000',2,100000,'100+000',48,7,1,0),
    ('002000',1,99500,'99+500',49,8,1,1)`);
  const getFirstAsync = mock.fn(
    /** Supply a deterministic response for the caller under test. */ async (
      sql: string,
      ...bindings: (number | string)[]
    ): Promise<Record<string, import("node:sqlite").SQLOutputValue> | null> =>
      database.prepare(sql).get(...bindings) ?? null,
  );
  const source: Pick<RailwayReferenceDatabase, "getFirstAsync"> = {
    getFirstAsync,
  };
  try {
    const middle = await findMilestoneNeighbours(source, id(100000));
    assert.deepEqual(
      getFirstAsync.mock.calls.map(
        /** Convert fixture values to the comparison shape used by this test. */ ({
          arguments: args,
        }: test.MockFunctionCall<
          (
            sql: string,
            ...bindings: (number | string)[]
          ) => Promise<Record<
            string,
            import("node:sqlite").SQLOutputValue
          > | null>,
          Promise<Record<string, import("node:sqlite").SQLOutputValue> | null>,
          [sql: string, ...bindings: (string | number)[]]
        >): [sql: string, ...bindings: (string | number)[]] => args,
      ),
      [
        [FIND_CURRENT_MILESTONE_QUERY, "001000", 1, 100000],
        [FIND_PREVIOUS_MILESTONE_QUERY, "001000", 1, 100000],
        [FIND_NEXT_MILESTONE_QUERY, "001000", 1, 100000],
      ],
    );
    assert.partialDeepStrictEqual(middle, { positionInSection: 2, total: 3 });
    assert.equal(middle?.current.id.value, "001000:1:100000");
    assert.equal(middle?.current.label, "100+000");
    assert.deepEqual(middle?.current.coordinates, {
      latitude: 46,
      longitude: 5,
    });
    assert.equal(middle?.previous?.id.value, "001000:1:99000");
    assert.equal(middle?.next?.label, "150+000");
    assert.deepEqual(middle?.next?.coordinates, { latitude: 47, longitude: 6 });
    assert.partialDeepStrictEqual(
      await findMilestoneNeighbours(source, id(99000)),
      {
        positionInSection: 1,
        total: 3,
        previous: undefined,
      },
    );
    assert.partialDeepStrictEqual(
      await findMilestoneNeighbours(source, id(150000)),
      {
        positionInSection: 3,
        total: 3,
        next: undefined,
      },
    );
    assert.partialDeepStrictEqual(
      await findMilestoneNeighbours(source, id(100000, 2)),
      {
        positionInSection: 1,
        total: 1,
        previous: undefined,
        next: undefined,
      },
    );
    assert.equal(await findMilestoneNeighbours(source, id(99500)), undefined);
    assert.equal(await findMilestoneNeighbours(source, id(0, 3)), undefined);
    database.exec(
      "UPDATE kilometric_points SET latitude=100 WHERE position_m=150000",
    );
    await assert.rejects(
      findMilestoneNeighbours(source, id(100000)),
      /next milestone result/,
    );
    await assert.rejects(
      findMilestoneNeighbours(source, id(150000)),
      /current milestone result/,
    );
    database.exec("DROP TABLE kilometric_points");
    await assert.rejects(findMilestoneNeighbours(source, id(100000)));
  } finally {
    database.close();
  }
});

each([
  {},
  { position_in_section: 0, total: 1 },
  { position_in_section: 2, total: 1 },
  { position_in_section: 1.5, total: 3 },
  { position_in_section: 1, total: Infinity },
])(
  "rejects malformed section position metadata %p",
  /** Require rejection of malformed section position metadata. */ function verifyRejectsMalformedSectionPositionMetadata(
    raw:
      | { position_in_section?: undefined; total?: undefined }
      | { position_in_section: number; total: number },
  ): void {
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ ():
        | import("../../src/typescript/domain/milestone-neighbours.ts").MilestoneNeighbours
        | undefined => milestoneRowsToNeighbours(raw, null, null),
      {
        message: new RegExp("Milestone section position result is invalid"),
      },
    );
  },
);

test("missing current records do not map unrelated neighbours", /** Exercise the case where missing current records do not map unrelated neighbours. */ function verifyMissingCurrentRecordsDoNotMapUnrelated(): void {
  assert.equal(milestoneRowsToNeighbours(null, {}, {}), undefined);
  assert.throws(
    /** Invoke the operation with the invalid input under test. */ ():
      | import("../../src/typescript/domain/milestone-neighbours.ts").MilestoneNeighbours
      | undefined =>
      milestoneRowsToNeighbours(
        {
          code_ligne: "001000",
          rg_troncon: 1,
          position_m: 100000,
          label: "100+000",
          latitude: 46,
          longitude: 5,
          position_in_section: 2,
          visibility_class: 0,
          total: 3,
        },
        {},
        null,
      ),
    /previous milestone result/,
  );
});
