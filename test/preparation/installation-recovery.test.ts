import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";

import { setupRailwayDatabase } from "../../src/preparation/import/install.ts";

const csv =
  "TYPE_REPER;PK;LIGNE;CODE_LIGNE;RG_TRONCON;latitude;longitude\nAny;000+100;001000-1;1000;1;48;2\n";
const geojson = '{"type":"FeatureCollection","features":[]}';
const reportName = "railway_reference.import-report.json";
const lockName = ".railway-database-install.lock";

/** Prepare the resource used by the surrounding test cases. */
function resource(
  name: string,
  value: string,
): {
  name: string;
  url: string;
  sha256: string;
  maxBytes: number;
  timeoutMs: number;
} {
  return {
    name,
    url: `https://example.test/${name}`,
    sha256: createHash("sha256").update(value).digest("hex"),
    maxBytes: Buffer.byteLength(value),
    timeoutMs: 1000,
  };
}

/** Prepare the options used by the surrounding test cases. */
function options(directory: string) {
  return {
    databasePath: join(directory, "reference.sqlite"),
    geojsonPath: join(directory, "railways.geojson"),
    resources: {
      milestones: resource("railway.csv", csv),
      railwayGeojson: resource("railway.geojson", geojson),
    },
    expectedSnapshot: {
      duplicateMilestoneCount: 0,
      fallbackSectionCount: 1,
      geometryCount: 0,
      geometryWithoutMilestoneCount: 0,
      milestoneCount: 1,
      railwaySectionCount: 1,
      skippedMilestoneCount: 0,
    },
    fetchImplementation:
      /** Supply a deterministic response for the caller under test. */ async (
        url: string | URL,
      ): Promise<import("undici-types").Response> =>
        new Response(String(url).endsWith(".csv") ? csv : geojson),
    logger: {
      /** Prepare the log used by the surrounding test cases. */ log(): void {},
      /** Prepare the warn used by the surrounding test cases. */ warn(): void {},
    },
  };
}

test("rejects aliased destinations before touching the previous assets", /** Require rejection of aliased destinations before touching the previous assets. */ async function verifyRejectsAliasedDestinationsBeforeTouchingThePrevious(t: test.TestContext): Promise<void> {
  const directory = fs.mkdtempSync(join(tmpdir(), "arow-install-"));
  t.after(
    /** Release the fixture resources when the case finishes. */ (): void =>
      fs.rmSync(directory, { recursive: true, force: true }),
  );
  const config = options(directory);
  fs.writeFileSync(config.databasePath, "previous database");
  fs.writeFileSync(join(directory, reportName), "previous report");
  const fetchImplementation = t.mock.fn(config.fetchImplementation);
  for (const geojsonPath of [
    config.databasePath,
    join(directory, reportName),
  ]) {
    await assert.rejects(
      setupRailwayDatabase({ ...config, geojsonPath, fetchImplementation }),
      /distinct output paths/,
    );
  }
  assert.equal(fetchImplementation.mock.callCount(), 0);
  assert.equal(
    fs.readFileSync(config.databasePath, "utf8"),
    "previous database",
  );
  assert.equal(
    fs.readFileSync(join(directory, reportName), "utf8"),
    "previous report",
  );
});

test("rolls back remaining assets and retains the original when one restore fails", /** Exercise the case where rolls back remaining assets and retains the original when one restore fails. */ async function verifyRollsBackRemainingAssetsAndRetainsThe(t: test.TestContext): Promise<void> {
  const directory = fs.mkdtempSync(join(tmpdir(), "arow-install-"));
  t.after(
    /** Release the fixture resources when the case finishes. */ (): void =>
      fs.rmSync(directory, { recursive: true, force: true }),
  );
  const config = options(directory);
  const reportPath = join(directory, reportName);
  for (const file of [config.databasePath, config.geojsonPath, reportPath]) {
    fs.writeFileSync(file, basename(file));
  }
  const publishError = new Error("publish failed");
  const rollbackError = new Error("rollback failed");
  const rename = fs.renameSync;
  const mock = t.mock.method(
    fs,
    "renameSync",
    /** Set up or exercise this case for the surrounding assertion. */ (
      from,
      to,
    ): void => {
      if (basename(String(from)) === "railway_reference.generated")
        throw publishError;
      if (basename(String(from)) === "backup-1-railways.geojson")
        throw rollbackError;
      return rename(from, to);
    },
  );
  syncBuiltinESMExports();
  try {
    await assert.rejects(
      setupRailwayDatabase(config),
      /** Invoke the operation with the invalid input under test. */ (
        error: unknown,
      ): true => {
        assert.ok(error instanceof AggregateError);
        assert.match(error.message, /Backups retained/);
        assert.deepEqual(error.errors, [publishError, rollbackError]);
        return true;
      },
    );
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(
    fs.readFileSync(config.databasePath, "utf8"),
    "reference.sqlite",
  );
  assert.equal(fs.readFileSync(reportPath, "utf8"), reportName);
  const workspace = fs
    .readdirSync(directory)
    .find(
      /** Set up or exercise this case for the surrounding assertion. */ (
        name: string,
      ): boolean => name.startsWith(".railway-database-") && name !== lockName,
    );
  assert.ok(workspace);
  assert.equal(
    fs.readFileSync(
      join(directory, workspace, "backup-1-railways.geojson"),
      "utf8",
    ),
    "railways.geojson",
  );
  assert.ok(fs.existsSync(join(directory, lockName)));
});

test("a second writer fails while the publication directory is locked", /** Exercise the case where a second writer fails while the publication directory is locked. */ async function verifyASecondWriterFailsWhileThePublication(t: test.TestContext): Promise<void> {
  const directory = fs.mkdtempSync(join(tmpdir(), "arow-install-"));
  t.after(
    /** Release the fixture resources when the case finishes. */ (): void =>
      fs.rmSync(directory, { recursive: true, force: true }),
  );
  const config = options(directory);
  fs.mkdirSync(join(directory, lockName));
  fs.writeFileSync(config.databasePath, "previous database");
  await assert.rejects(setupRailwayDatabase(config), { code: "EEXIST" });
  assert.deepEqual(fs.readdirSync(directory).sort(), [
    lockName,
    "reference.sqlite",
  ]);
  assert.equal(
    fs.readFileSync(config.databasePath, "utf8"),
    "previous database",
  );
});
