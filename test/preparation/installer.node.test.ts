import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  afterEach,
  beforeEach,
  describe,
  mock,
  test,
  type Mock,
} from "node:test";
import { each } from "../cases.ts";

import { parseMilestoneCsv } from "../../src/preparation/import/csv.ts";
import { normalizeRailwayGeoJson } from "../../src/typescript/reference/geometry.ts";
import { setupRailwayDatabase } from "../../src/preparation/import/install.ts";
import { validateRailwayAssets } from "../../src/preparation/import/asset-validation.ts";
import { validateBundledRailwayAssets } from "../../src/preparation/snapshot/asset-validation.ts";
import type {
  FetchImplementation,
  GenerationLogger,
  RailwayResources,
  SetupOptions,
} from "../../src/preparation/import/types.ts";

function includes(message: string): RegExp {
  return new RegExp(RegExp.escape(message));
}

const FIXTURE_SNAPSHOT = Object.freeze({
  fallbackSectionCount: 1,
  geometryCount: 1,
  geometryWithoutMilestoneCount: 0,
  milestoneCount: 3,
  duplicateMilestoneCount: 1,
  railwaySectionCount: 2,
  skippedMilestoneCount: 1,
});

const RAW_GEOJSON = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [2, 48],
          [2.1, 48.1],
        ],
      },
      properties: {
        type_ligne: "Ligne",
        idgaia: "gaia-1",
        code_ligne: "001000",
        lib_ligne: "Ligne de test",
        rg_troncon: 1,
        pkd: "001+000",
        pkf: "002+000",
        x_d_l93: 1,
        y_d_l93: 2,
        x_f_l93: 3,
        y_f_l93: 4,
        x_d_wgs84: 2,
        y_d_wgs84: 48,
        x_f_wgs84: 2.1,
        y_f_wgs84: 48.1,
        c_geo_d: "48,2",
        c_geo_f: { lat: 48.1, lon: 2.1 },
        geo_point_2d: { lat: 48.05, lon: 2.05 },
      },
    },
  ],
};

const RAW_CSV = [
  "TYPE_REPER;PK;LIGNE;CODE_LIGNE;RG_TRONCON;latitude;longitude",
  "Hectomètre;001+100;001000-1;1000;1;48.01;2.01",
  "Kilomètre;001+000;001000-1;1000;1;48.0;2.0",
  "Kilomètre;D+000;001000-1;1000;1;48.1;2.1",
  "Kilomètre;2+000;008000-2;8000;;47,5;1,25",
  "Y - Bif;1+000;001000-1;1000;1;49;3",
  "",
].join("\n");

interface RailwayFixtures {
  readonly buffers: ReadonlyMap<string, Uint8Array>;
  readonly manifest: RailwayResources;
}

function checksum(buffer: Uint8Array): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function fixtureResources(): RailwayFixtures {
  const geojson = Buffer.from(JSON.stringify(RAW_GEOJSON));
  const milestones = Buffer.from(RAW_CSV, "latin1");
  return {
    buffers: new Map([
      ["https://example.test/railways", geojson],
      ["https://example.test/milestones", milestones],
    ]),
    manifest: {
      railwayGeojson: {
        maxBytes: geojson.length,
        timeoutMs: 1000,
        name: "railways.geojson",
        sha256: checksum(geojson),
        url: "https://example.test/railways",
      },
      milestones: {
        maxBytes: milestones.length,
        timeoutMs: 1000,
        name: "milestones.csv",
        sha256: checksum(milestones),
        url: "https://example.test/milestones",
      },
    },
  };
}

function fixtureFetch(
  buffers: ReadonlyMap<string, Uint8Array>,
): Mock<FetchImplementation> {
  return mock.fn(async (input: string | URL) => {
    const body = buffers.get(input.toString());
    if (body === undefined) {
      return new Response("Not found", { status: 404 });
    }
    return new Response(Uint8Array.from(body).buffer, {
      headers: { "content-type": "application/octet-stream" },
    });
  });
}

describe("railway database setup", () => {
  let directory: string;
  let databasePath: string;
  let geojsonPath: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "arow-railway-database-"));
    databasePath = join(directory, "railway_reference.sqlite");
    geojsonPath = join(directory, "lignes-par-type.geojson");
  });

  afterEach(() => {
    rmSync(directory, { force: true, recursive: true });
  });

  function fixtureSetupOptions(
    logger: GenerationLogger = { log: () => undefined, warn: () => undefined },
  ) {
    const { buffers, manifest } = fixtureResources();
    return {
      databasePath,
      expectedSnapshot: FIXTURE_SNAPSHOT,
      fetchImplementation: fixtureFetch(buffers),
      geojsonPath,
      logger,
      resources: manifest,
    } satisfies SetupOptions;
  }

  async function generateValidFixtureAssets(): Promise<void> {
    await setupRailwayDatabase(fixtureSetupOptions());
  }

  async function expectSetupFailurePreservesOutputs(
    fixtures: RailwayFixtures,
    expectedMessage: string,
    fetchImplementation: FetchImplementation = fixtureFetch(fixtures.buffers),
  ): Promise<void> {
    writeFileSync(geojsonPath, "existing geojson");
    writeFileSync(databasePath, "existing database");
    writeFileSync(
      join(directory, "railway_reference.import-report.json"),
      "existing report",
    );

    await assert.rejects(
      setupRailwayDatabase({
        databasePath,
        expectedSnapshot: FIXTURE_SNAPSHOT,
        fetchImplementation,
        geojsonPath,
        resources: fixtures.manifest,
      }),
      { message: includes(expectedMessage) },
    );
    assert.equal(readFileSync(geojsonPath, "utf8"), "existing geojson");
    assert.equal(readFileSync(databasePath, "utf8"), "existing database");
    assert.equal(
      readFileSync(
        join(directory, "railway_reference.import-report.json"),
        "utf8",
      ),
      "existing report",
    );
    assert.equal(
      readdirSync(directory).some((name) =>
        name.startsWith(".railway-database-"),
      ),
      false,
    );
  }

  test("downloads, validates, and deterministically prepares all assets", async () => {
    const logger = {
      log: mock.fn<(message: string) => void>(),
      warn: mock.fn<(message: string) => void>(),
    } satisfies GenerationLogger;
    const options = fixtureSetupOptions(logger);
    const fetchImplementation = options.fetchImplementation;

    assert.deepEqual(await setupRailwayDatabase(options), FIXTURE_SNAPSHOT);
    assert.ok(
      logger.warn.mock.calls.some(({ arguments: args }) =>
        args.includes("Skipped unsupported milestone D+000 at CSV line 4"),
      ),
    );

    const { geojson } = normalizeRailwayGeoJson(
      JSON.parse(readFileSync(geojsonPath, "utf8")),
    );
    assert.partialDeepStrictEqual(geojson.features[0], { id: "001000:1" });
    assert.ok(!Object.hasOwn(geojson.features[0].properties, "x_d_l93"));
    assert.deepEqual(readdirSync(directory).sort(), [
      "lignes-par-type.geojson",
      "railway_reference.import-report.json",
      "railway_reference.sqlite",
    ]);

    const database = new DatabaseSync(databasePath, { readOnly: true });
    assert.deepEqual(
      {
        ...database
          .prepare("SELECT COUNT(*) AS count FROM railway_sections")
          .get(),
      },
      { count: 2 },
    );
    assert.deepEqual(
      {
        ...database
          .prepare("SELECT COUNT(*) AS count FROM kilometric_points")
          .get(),
      },
      { count: 3 },
    );
    assert.deepEqual(
      {
        ...database
          .prepare(
            `SELECT code_ligne, rg_troncon, position_m, latitude, longitude
           FROM kilometric_points
           WHERE code_ligne = '008000'`,
          )
          .get(),
      },
      {
        code_ligne: "008000",
        latitude: 47.5,
        longitude: 1.25,
        position_m: 2000,
        rg_troncon: 2,
      },
    );
    assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), []);
    database.close();

    const firstGeojson = readFileSync(geojsonPath);
    const firstDatabase = readFileSync(databasePath);
    const reportPath = join(directory, "railway_reference.import-report.json");
    const firstReport = readFileSync(reportPath);
    await setupRailwayDatabase(options);
    assert.deepEqual(readFileSync(geojsonPath), firstGeojson);
    assert.deepEqual(readFileSync(databasePath), firstDatabase);
    assert.deepEqual(readFileSync(reportPath), firstReport);
    assert.equal(fetchImplementation.mock.callCount(), 4);
  });

  test("validates prepared railway assets without modifying them", async () => {
    await generateValidFixtureAssets();
    const originalGeojson = readFileSync(geojsonPath);
    const originalDatabase = readFileSync(databasePath);

    assert.doesNotThrow(() =>
      validateRailwayAssets({
        databasePath,
        expectedSnapshot: FIXTURE_SNAPSHOT,
        geojsonPath,
      }),
    );
    assert.deepEqual(readFileSync(geojsonPath), originalGeojson);
    assert.deepEqual(readFileSync(databasePath), originalDatabase);
  });

  test("build validation needs no import report while local validation requires it", async () => {
    await generateValidFixtureAssets();
    rmSync(join(directory, "railway_reference.import-report.json"));
    assert.doesNotThrow(() =>
      validateBundledRailwayAssets({
        databasePath,
        geojsonPath,
        expectedSnapshot: FIXTURE_SNAPSHOT,
      }),
    );
    assert.throws(
      () =>
        validateRailwayAssets({
          databasePath,
          geojsonPath,
          expectedSnapshot: FIXTURE_SNAPSHOT,
        }),
      { message: includes("Run `npm run database:setup`") },
    );
  });

  test("reports a missing GeoJSON asset with setup guidance", async () => {
    await generateValidFixtureAssets();

    assert.throws(
      () =>
        validateRailwayAssets({
          databasePath,
          expectedSnapshot: FIXTURE_SNAPSHOT,
          geojsonPath: join(directory, "missing.geojson"),
        }),
      {
        message: includes(
          "Railway GeoJSON asset is missing or invalid. ENOENT: no such file or directory",
        ),
      },
    );
    assert.throws(
      () =>
        validateRailwayAssets({
          databasePath,
          expectedSnapshot: FIXTURE_SNAPSHOT,
          geojsonPath: join(directory, "missing.geojson"),
        }),
      { message: includes("Run `npm run database:setup`") },
    );
  });

  each([undefined, "001000:2"])(
    "rejects a bundled feature with ID %s",
    async (id) => {
      await generateValidFixtureAssets();
      const { geojson } = normalizeRailwayGeoJson(RAW_GEOJSON);
      writeFileSync(
        geojsonPath,
        JSON.stringify({
          ...geojson,
          features: geojson.features.map((feature) => ({ ...feature, id })),
        }),
      );

      assert.throws(
        () =>
          validateBundledRailwayAssets({
            databasePath,
            geojsonPath,
            expectedSnapshot: FIXTURE_SNAPSHOT,
          }),
        { message: includes("Railway feature 0 id must be 001000:1") },
      );
    },
  );

  test("reports a missing SQLite asset with setup guidance", async () => {
    await generateValidFixtureAssets();

    assert.throws(
      () =>
        validateRailwayAssets({
          databasePath: join(directory, "missing.sqlite"),
          expectedSnapshot: FIXTURE_SNAPSHOT,
          geojsonPath,
        }),
      { message: includes("Railway SQLite asset is missing or invalid") },
    );
    assert.throws(
      () =>
        validateRailwayAssets({
          databasePath: join(directory, "missing.sqlite"),
          expectedSnapshot: FIXTURE_SNAPSHOT,
          geojsonPath,
        }),
      { message: includes("Run `npm run database:setup`") },
    );
  });

  test("rejects malformed GeoJSON and corrupt SQLite assets", async () => {
    await generateValidFixtureAssets();
    writeFileSync(geojsonPath, "not JSON");

    assert.throws(
      () =>
        validateRailwayAssets({
          databasePath,
          expectedSnapshot: FIXTURE_SNAPSHOT,
          geojsonPath,
        }),
      { message: includes("Railway GeoJSON asset is missing or invalid") },
    );

    await generateValidFixtureAssets();
    writeFileSync(databasePath, "not SQLite");
    assert.throws(
      () =>
        validateRailwayAssets({
          databasePath,
          expectedSnapshot: FIXTURE_SNAPSHOT,
          geojsonPath,
        }),
      { message: includes("Railway SQLite asset is missing or invalid") },
    );
  });

  test("rejects assets whose counts do not match the expected snapshot", async () => {
    await generateValidFixtureAssets();

    assert.throws(
      () =>
        validateRailwayAssets({
          databasePath,
          expectedSnapshot: { ...FIXTURE_SNAPSHOT, geometryCount: 2 },
          geojsonPath,
        }),
      {
        message: includes(
          "Railway GeoJSON asset is missing or invalid. Expected 2 railway features, received 1",
        ),
      },
    );

    assert.throws(
      () =>
        validateRailwayAssets({
          databasePath,
          expectedSnapshot: { ...FIXTURE_SNAPSHOT, milestoneCount: 4 },
          geojsonPath,
        }),
      {
        message: includes(
          "Generated database row counts do not match their sources",
        ),
      },
    );
  });

  test("rejects a database built with the previous schema version", async () => {
    await generateValidFixtureAssets();
    const database = new DatabaseSync(databasePath);
    try {
      database.exec("PRAGMA user_version = 4");
    } finally {
      database.close();
    }

    assert.throws(
      () =>
        validateRailwayAssets({
          databasePath,
          expectedSnapshot: FIXTURE_SNAPSHOT,
          geojsonPath,
        }),
      /schema version must be 5.*npm run database:setup/,
    );
  });

  test("preserves existing outputs when a download checksum fails", async () => {
    const { buffers, manifest } = fixtureResources();
    const invalidManifest: RailwayResources = {
      ...manifest,
      milestones: {
        ...manifest.milestones,
        sha256: "0".repeat(64),
      },
    };

    await expectSetupFailurePreservesOutputs(
      { buffers, manifest: invalidManifest },
      "checksum mismatch",
    );
  });

  each(["size", "timeout", "stream"])(
    "preserves outputs and waits for siblings after %s failure",
    async (failure) => {
      const fixtures = fixtureResources();
      let siblingFinished = false;
      let failedBodyCancelled = false;
      const manifest: RailwayResources = {
        ...fixtures.manifest,
        railwayGeojson: {
          ...fixtures.manifest.railwayGeojson,
          maxBytes: 1,
          timeoutMs: 20,
        },
      };
      const fetchImplementation: FetchImplementation = async (input) => {
        if (input.toString() === manifest.railwayGeojson.url) {
          return new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                if (failure === "size")
                  controller.enqueue(Buffer.from("too big"));
                if (failure === "stream")
                  controller.error(new Error("fixture stream failed"));
              },
              cancel() {
                failedBodyCancelled = true;
              },
            }),
          );
        }
        if (input.toString() === manifest.milestones.url) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          siblingFinished = true;
        }
        return new Response(
          Uint8Array.from(fixtures.buffers.get(input.toString())!).buffer,
        );
      };
      await expectSetupFailurePreservesOutputs(
        { ...fixtures, manifest },
        failure === "size"
          ? "byte limit"
          : failure === "timeout"
            ? "timed out"
            : "fixture stream failed",
        fetchImplementation,
      );
      assert.equal(siblingFinished, true);
      if (failure !== "stream") assert.equal(failedBodyCancelled, true);
    },
  );

  test("retains the first duplicate and skips unsupported PK formats", () => {
    const parsed = parseMilestoneCsv(Buffer.from(RAW_CSV, "latin1"));
    assert.equal(parsed.milestones.length, 3);
    assert.deepEqual(parsed.duplicates, [
      {
        id: "001000:1:1000",
        kept: {
          lineNumber: 3,
          label: "001+000",
          type: "Kilomètre",
          latitude: "48.0",
          longitude: "2.0",
        },
        discarded: {
          lineNumber: 6,
          label: "1+000",
          type: "Y - Bif",
          latitude: "49",
          longitude: "3",
        },
      },
    ]);
    assert.deepEqual(parsed.skipped, [
      { label: "D+000", lineNumber: 4, reason: "unsupported-pk" },
    ]);
  });

  test("rejects unexpected GeoJSON properties", () => {
    const rawGeojson = {
      ...structuredClone(RAW_GEOJSON),
      features: RAW_GEOJSON.features.map((feature, index) =>
        index === 0
          ? {
              ...feature,
              properties: { ...feature.properties, unexpected: true },
            }
          : feature,
      ),
    };
    assert.throws(() => normalizeRailwayGeoJson(rawGeojson), {
      message: includes("contains unexpected property unexpected"),
    });
  });
});
