import assert from "node:assert/strict";
import { test } from "node:test";

import { milestoneRowsBySection } from "../../src/preparation/import/milestone-metadata.ts";
import { parseMilestoneCsv } from "../../src/preparation/import/csv.ts";

test("classes describe retained numerical PKs after source-order deduplication", /** Exercise the case where classes describe retained numerical PKs after source-order deduplication. */ function verifyClassesDescribeRetainedNumericalPKsAfterSource(): void {
  const csv = [
    "TYPE_REPER;PK;LIGNE;CODE_LIGNE;RG_TRONCON;latitude;longitude",
    "Autre;000+772;001000-1;1000;1;45;4",
    "Kilomètre;0+772;001000-1;1000;1;46;5",
    "Hectomètre;000+000;001000-1;1000;1;45;4",
    "Autre;000+500;001000-1;1000;1;45;4",
    "Kilomètre;000+100;001000-1;1000;1;45;4",
    "Autre;D+000;001000-1;1000;1;45;4",
  ].join("\n");
  const imported = parseMilestoneCsv(Buffer.from(csv, "latin1"));
  const rows = milestoneRowsBySection(imported.milestones).get("001000:1");
  assert.equal(imported.duplicates.length, 1);
  assert.equal(imported.skipped.length, 1);
  assert.deepEqual(
    rows?.map(
      /** Convert fixture values to the comparison shape used by this test. */ (
        row: import("../../src/typescript/reference/records.ts").KilometricPointDatabaseRow,
      ): number[] => [
        row.position_m,
        row.visibility_class,
        row.position_in_section,
      ],
    ),
    [
      [0, 0, 1],
      [100, 2, 2],
      [500, 1, 3],
      [772, 3, 4],
    ],
  );
  assert.partialDeepStrictEqual(rows?.[3], {
    label: "000+772",
    latitude: 45,
    longitude: 4,
  });
});
