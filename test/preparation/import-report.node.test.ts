import assert from "node:assert/strict";
import { test } from "node:test";

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  duplicateFilterWarning,
  validateImportReport,
} from "../../src/preparation/import/import-report.ts";
import {
  createStagingWorkspace,
  promoteStagedOutputs,
  removeStagingWorkspace,
} from "../../src/preparation/import/staging.ts";
import { setupRailwayDatabase } from "../../src/preparation/import/install.ts";

test("warns in red and bold, preserves plain output, and respects NO_COLOR", /** Exercise the case where warns in red and bold, preserves plain output, and respects NO_COLOR. */ function verifyWarnsInRedAndBoldPreservesPlain(): void {
  const previous = process.env.NO_COLOR;
  try {
    delete process.env.NO_COLOR;
    const plain = duplicateFilterWarning(908, "/audit.json", { colors: false });
    assert.equal(plain.includes("WARNING: DUPLICATE FILTER APPLIED"), true);
    assert.equal(
      plain.includes("908 duplicate rows. Audit: /audit.json"),
      true,
    );
    assert.equal(plain.includes("\u001b"), false);
    const colored = duplicateFilterWarning(908, "/audit.json", {
      colors: true,
    });
    assert.equal(colored.includes("\u001b[31m"), true);
    assert.equal(colored.includes("\u001b[1m"), true);
    process.env.NO_COLOR = "1";
    assert.equal(
      duplicateFilterWarning(908, "/audit.json", { colors: true }),
      plain,
    );
  } finally {
    if (previous === undefined) delete process.env.NO_COLOR;
    else process.env.NO_COLOR = previous;
  }
});

test("rolls back all three outputs when promotion fails partway through", /** Exercise the case where rolls back all three outputs when promotion fails partway through. */ function verifyRollsBackAllThreeOutputsWhenPromotion(): void {
  const directory = mkdtempSync(join(tmpdir(), "arow-promotion-"));
  const workspace = createStagingWorkspace({
    databasePath: join(directory, "reference.sqlite"),
    geojsonPath: join(directory, "railways.geojson"),
  });
  const outputs = [
    workspace.targetImportReportPath,
    workspace.targetGeojsonPath,
    workspace.targetDatabasePath,
  ];
  try {
    for (const path of outputs) writeFileSync(path, `previous:${path}`);
    writeFileSync(workspace.stagedImportReportPath, "new report");
    writeFileSync(workspace.stagedGeojsonPath, "new geometry");
    // The missing staged database fails after the first two promotions.
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): void =>
        promoteStagedOutputs(workspace),
    );
    for (const path of outputs)
      assert.equal(readFileSync(path, "utf8"), `previous:${path}`);
  } finally {
    removeStagingWorkspace(workspace);
    rmSync(directory, { recursive: true, force: true });
  }
});

test("validates detailed audit counts and filtering policy", /** Verify that the implementation validates detailed audit counts and filtering policy. */ async function verifyValidatesDetailedAuditCountsAndFilteringPolicy(): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "arow-report-"));
  try {
    const csv = Buffer.from(
      "TYPE_REPER;PK;LIGNE;CODE_LIGNE;RG_TRONCON;latitude;longitude\nAny;000+100;001000-1;1000;1;48;2\nOther;0+100;001000-1;1000;1;49;3\nOther;D+000;001000-1;1000;1;48;2\n",
    );
    const geojson = Buffer.from('{"type":"FeatureCollection","features":[]}');
    const { createHash } = await import("node:crypto");
    const resource =
      /** Supply a deterministic response for the caller under test. */ (
        name: string,
        data: Buffer,
      ): {
        name: string;
        url: string;
        sha256: string;
        maxBytes: number;
        timeoutMs: number;
      } => ({
        name,
        url: `https://example.test/${name}`,
        sha256: createHash("sha256").update(data).digest("hex"),
        maxBytes: data.length,
        timeoutMs: 1000,
      });
    const summary = await setupRailwayDatabase({
      databasePath: join(directory, "reference.sqlite"),
      geojsonPath: join(directory, "railways.geojson"),
      expectedSnapshot: {
        duplicateMilestoneCount: 1,
        fallbackSectionCount: 1,
        geometryCount: 0,
        geometryWithoutMilestoneCount: 0,
        milestoneCount: 1,
        railwaySectionCount: 1,
        skippedMilestoneCount: 1,
      },
      resources: {
        milestones: resource("source.csv", csv),
        railwayGeojson: resource("source.geojson", geojson),
      },
      fetchImplementation:
        /** Supply a deterministic response for the caller under test. */ async (
          url: string | URL,
        ): Promise<import("undici-types").Response> =>
          new Response(String(url).endsWith(".csv") ? csv : geojson),
      logger: {
        log: /** Supply a deterministic response for the caller under test. */ (): undefined =>
          undefined,
        warn: /** Supply a deterministic response for the caller under test. */ (): undefined =>
          undefined,
      },
    });
    const path = join(directory, "railway_reference.import-report.json");
    const report = JSON.parse(readFileSync(path, "utf8"));
    assert.partialDeepStrictEqual(report, {
      formatVersion: 1,
      duplicatePolicy: "FIRST_CSV_OCCURRENCE_WINS",
      summary: {
        milestoneCount: 1,
        duplicateMilestoneCount: 1,
        skippedMilestoneCount: 1,
      },
      unsupported: [
        { label: "D+000", lineNumber: 4, reason: "unsupported-pk" },
      ],
      duplicates: [
        {
          id: "001000:1:100",
          kept: { lineNumber: 2, type: "Any", latitude: "48" },
          discarded: { lineNumber: 3, type: "Other", latitude: "49" },
        },
      ],
    });
    assert.doesNotThrow(
      /** Invoke the operation with the accepted input under test. */ (): void =>
        validateImportReport(path, summary),
    );
    writeFileSync(path, JSON.stringify({ ...report, duplicates: [] }));
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): void =>
        validateImportReport(path, summary),
      {
        message: new RegExp("filtering counts"),
      },
    );
    writeFileSync(
      path,
      JSON.stringify({ ...report, duplicatePolicy: "last-wins" }),
    );
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): void =>
        validateImportReport(path, summary),
      {
        message: new RegExp("filtering policy"),
      },
    );
    const reversed = structuredClone(report);
    reversed.duplicates[0].kept.lineNumber = 5;
    writeFileSync(path, JSON.stringify(reversed));
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): void =>
        validateImportReport(path, summary),
      {
        message: new RegExp("first-occurrence"),
      },
    );
    const wrongPosition = structuredClone(report);
    wrongPosition.duplicates[0].discarded.label = "001+100";
    writeFileSync(path, JSON.stringify(wrongPosition));
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): void =>
        validateImportReport(path, summary),
      {
        message: new RegExp("identity disagrees"),
      },
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
