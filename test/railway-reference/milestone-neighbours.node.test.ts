import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { each } from "../cases.ts";

import { DatabaseSync } from "node:sqlite";
import type { RailwayReferenceDatabase } from "../../src/reference/reader.ts";
import { MilestoneId } from "../../src/domain/milestone-id.ts";
import { RailwaySectionId } from "../../src/domain/railway-section-id.ts";
import { findMilestoneNeighbours } from "../../src/reference/repository.ts";
import {
  readPreviousMilestoneRow,
  readNextMilestoneRow,
  readCurrentMilestoneRow,
} from "../../src/reference/reader.ts";
import {
  FIND_PREVIOUS_MILESTONE_QUERY,
  FIND_NEXT_MILESTONE_QUERY,
  FIND_CURRENT_MILESTONE_QUERY,
} from "../../src/reference/queries.ts";
import { milestoneRowsToNeighbours } from "../../src/reference/milestone-neighbours-mapper.ts";

const id = (position: number, rank = 1, code = "001000") =>
  new MilestoneId(new RailwaySectionId(code, rank), position);

each([
  ["previous", readPreviousMilestoneRow, FIND_PREVIOUS_MILESTONE_QUERY],
  ["next", readNextMilestoneRow, FIND_NEXT_MILESTONE_QUERY],
  ["current", readCurrentMilestoneRow, FIND_CURRENT_MILESTONE_QUERY],
] as const)(
  "binds canonical identity and passes raw %s results through",
  async (_name, readRow, query) => {
    const raw = { untrusted: true };
    const getFirstAsync = mock.fn(async () => {
      throw new Error("database unavailable");
    });
    getFirstAsync.mock.mockImplementationOnce(async () => raw, 0);
    getFirstAsync.mock.mockImplementationOnce(async () => null, 1);
    const source = { getFirstAsync };
    assert.equal(await readRow(source, id(99000)), raw);
    assert.deepEqual(getFirstAsync.mock.calls[0]?.arguments, [
      query,
      "001000",
      1,
      99000,
    ]);
    assert.equal(await readRow(source, id(99000)), null);
    await assert.rejects(readRow(source, id(99000)), {
      message: new RegExp("database unavailable"),
    });
  },
);

test("numeric adjacency skips gaps, isolates sections and lines, and counts only recorded PKs", async () => {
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
  const source: Pick<RailwayReferenceDatabase, "getFirstAsync"> = {
    getFirstAsync: mock.fn(
      async (sql: string, ...bindings: (number | string)[]) =>
        database.prepare(sql).get(...bindings) ?? null,
    ),
  };
  try {
    const middle = await findMilestoneNeighbours(source, id(100000));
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
])("rejects malformed section position metadata %p", (raw) => {
  assert.throws(() => milestoneRowsToNeighbours(raw, null, null), {
    message: new RegExp("Milestone section position result is invalid"),
  });
});

test("missing current records do not map unrelated neighbours", () => {
  assert.equal(milestoneRowsToNeighbours(null, {}, {}), undefined);
  assert.throws(
    () =>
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
