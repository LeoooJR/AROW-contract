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

function resource(name: string, value: string) {
  return {
    name,
    url: `https://example.test/${name}`,
    sha256: createHash("sha256").update(value).digest("hex"),
    maxBytes: Buffer.byteLength(value),
    timeoutMs: 1000,
  };
}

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
    fetchImplementation: async (url: string | URL) =>
      new Response(String(url).endsWith(".csv") ? csv : geojson),
    logger: { log() {}, warn() {} },
  };
}

test("rejects aliased destinations before touching the previous assets", async (t) => {
  const directory = fs.mkdtempSync(join(tmpdir(), "arow-install-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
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

test("rolls back remaining assets and retains the original when one restore fails", async (t) => {
  const directory = fs.mkdtempSync(join(tmpdir(), "arow-install-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const config = options(directory);
  const reportPath = join(directory, reportName);
  for (const file of [config.databasePath, config.geojsonPath, reportPath]) {
    fs.writeFileSync(file, basename(file));
  }
  const publishError = new Error("publish failed");
  const rollbackError = new Error("rollback failed");
  const rename = fs.renameSync;
  const mock = t.mock.method(fs, "renameSync", (from, to) => {
    if (basename(String(from)) === "railway_reference.generated")
      throw publishError;
    if (basename(String(from)) === "backup-1-railways.geojson")
      throw rollbackError;
    return rename(from, to);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(setupRailwayDatabase(config), (error) => {
      assert.ok(error instanceof AggregateError);
      assert.match(error.message, /Backups retained/);
      assert.deepEqual(error.errors, [publishError, rollbackError]);
      return true;
    });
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
    .find((name) => name.startsWith(".railway-database-") && name !== lockName);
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

test("a second writer fails while the publication directory is locked", async (t) => {
  const directory = fs.mkdtempSync(join(tmpdir(), "arow-install-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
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
