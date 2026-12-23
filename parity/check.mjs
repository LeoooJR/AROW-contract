import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createRailwayDatabase } from "@arow/contract/node/import/database";
import { normalizeRailwayGeoJson } from "@arow/contract/reference/geometry";

const root = fileURLToPath(new URL("../", import.meta.url));
const python =
  process.env.AROW_PYTHON ??
  (process.platform === "win32" ? "python" : "python3");
const read = /** Read a parity fixture using its repository-relative path. */ (
  file,
) => JSON.parse(readFileSync(join(root, file), "utf8"));
const operations = read("parity/operations.json");
const fixture = read("fixtures/application-parity.json");
const wire = read("fixtures/exchange-v1.json");
const cases = [
  ...fixture,
  ...["valid", "invalid"].flatMap(
    /** Keep this assertion or setup step scoped to its surrounding case. */ (
      kind,
    ) =>
      wire[kind].map(
        /** Project the records to the fields compared by the fixture. */ ({
          message,
        }) => ({
          operation: "exchange_wire",
          args: [message],
          expect: { value: kind === "valid" },
        }),
      ),
  ),
];

const workspace = mkdtempSync(join(tmpdir(), "arow-parity-"));
const databaseName = "railway_reference.sqlite";
const geometryName = "lignes-par-type.geojson";
const rawGeometry = {
  type: "FeatureCollection",
  features: [1, 3].map(
    /** Project the records to the fields compared by the fixture. */ (
      rank,
    ) => ({
      type: "Feature",
      properties: {
        code_ligne: "893000",
        rg_troncon: rank,
        idgaia: "fixture",
        lib_ligne: "Épinay",
        type_ligne: "Ligne",
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [179, 45, 2],
          [-179, 46],
        ],
      },
    }),
  ),
};
const { sections, geojson } = normalizeRailwayGeoJson(rawGeometry);
const points = [
  [1, 499752, 4],
  [1, 508900, 4],
  [1, 509000, 179],
  [1, 509100, -179],
  [1, 511600, 4],
  [2, 509000, 4],
].map(
  /** Project the records to the fields compared by the fixture. */ ([
    rank,
    positionMeters,
    longitude,
  ]) => ({
    code: "893000",
    rank,
    positionMeters,
    longitude,
    latitude: 45,
    label: `${Math.floor(positionMeters / 1000)}+${String(positionMeters % 1000).padStart(3, "0")}`,
  }),
);
const synthetic = {
  bundle: workspace,
  summary: {
    duplicateMilestoneCount: 0,
    fallbackSectionCount: 1,
    geometryCount: 2,
    geometryWithoutMilestoneCount: 1,
    milestoneCount: 6,
    railwaySectionCount: 3,
    skippedMilestoneCount: 0,
  },
};

/** Run one language implementation with the shared request over standard input. */
function run(command, file, request) {
  return JSON.parse(
    execFileSync(command, [join(root, "parity", file)], {
      input: JSON.stringify(request),
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    }),
  );
}

/** Compare the operation inventory and check every result against the other language and its fixture. */
function check(request, label) {
  const ts = run(process.execPath, "typescript.mjs", request);
  const py = run(python, "python.py", request);
  assert.deepEqual(ts.operations, operations, "TypeScript operation inventory");
  assert.deepEqual(py.operations, operations, "Python operation inventory");
  assert.equal(ts.results.length, request.cases.length);
  assert.equal(py.results.length, request.cases.length);
  request.cases.forEach(
    /** Identify the compared operation and arguments when a fixture result differs. */ (
      { operation, args, expect },
      index,
    ) => {
      const name = `${label} case ${index + 1} (${operation})`;
      assert.deepEqual(
        py.results[index],
        ts.results[index],
        `${name}\n${JSON.stringify(args)}`,
      );
      if (expect !== undefined)
        assert.deepEqual(ts.results[index], expect, name);
    },
  );
  return ts.results;
}

/** Sample additional Unicode and railway cases reproducibly from a fixed seed. */
function deterministicCases() {
  let seed = 0x893000;
  const next =
    /** Advance the fixed seed so parity checks cover the same input sequence on every run. */ () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };
  const names = [
    "Épinay",
    "E\u0301pinay",
    "Lyon",
    "Žilina",
    "\u{10400}",
    "ΟΣ",
    "abc\u0301\u0327",
    "각",
    "\u{10D50}",
    "İstanbul",
  ];
  return Array.from(
    { length: 100 },
    /** Keep this assertion or setup step scoped to its surrounding case. */ () => {
      const a = (next() % 36000) / 32 - 550;
      const b = next() % 100000;
      const text = `${names[next() % names.length]} ${names[next() % names.length]}`;
      return [
        { operation: "viewport", args: [[a, -60, a + b / 100, 60]] },
        { operation: "normalize_text", args: [text] },
        { operation: "format_coordinate", args: [a, "E", "O"] },
        {
          operation: "parse_pk",
          args: [`${b}+${String(next() % 1000).padStart(3, "0")}`],
        },
      ];
    },
  ).flat();
}

/** Compare both implementations on the full published catalogue and downstream regression cases. */
function checkPinned(bundle) {
  const queries = [
    { operation: "validate_assets", args: [] },
    { operation: "load_catalogue", args: [] },
    ...["893", "893000", "lyon", "Épinay", "gare"].map(
      /** Project the records to the fields compared by the fixture. */ (
        query,
      ) => ({
        operation: "search_catalogue",
        args: [query],
      }),
    ),
    { operation: "find_bounds", args: ["893000", 1] },
    {
      operation: "find_milestone",
      args: ["893000", 1, 500752],
      expect: { value: null },
    },
    { operation: "find_neighbours", args: ["893000", 1, 509000] },
  ];
  const results = check({ bundle, cases: queries }, "pinned");
  const catalogue = results[1].value;
  const db = new DatabaseSync(join(bundle, databaseName), { readOnly: true });
  try {
    const previous = db
      .prepare(
        `
      SELECT code_ligne AS code, lib_ligne AS name FROM railway_sections
      WHERE milestone_count > 0 GROUP BY code_ligne ORDER BY lib_ligne, code_ligne
    `,
      )
      .all()
      .sort(
        /** Keep this assertion or setup step scoped to its surrounding case. */ (
          a,
          b,
        ) => a.name.localeCompare(b.name, "fr"),
      );
    assert.equal(catalogue.length, 1016);
    assert.deepEqual(
      catalogue.map(
        /** Project the records to the fields compared by the fixture. */ (
          item,
        ) => item.code,
      ),
      previous.map(
        /** Project the records to the fields compared by the fixture. */ (
          item,
        ) => item.code,
      ),
    );
  } finally {
    db.close();
  }
  const { first, last } = results.at(-3).value;
  assert.equal(first.properties.label, "499+752");
  assert.equal(last.properties.label, "511+600");
  const { previous, next } = results.at(-1).value;
  assert.equal(previous.properties.label, "508+900");
  assert.equal(next.properties.label, "509+100");
  console.log(
    `Pinned SQLite parity passed for ${catalogue.length} lines and the 893000:1 regression`,
  );
}

try {
  assert.deepEqual(
    [
      ...new Set(
        cases.map(
          /** Project the records to the fields compared by the fixture. */ (
            item,
          ) => item.operation,
        ),
      ),
    ].sort(),
    operations,
    "Expected fixture coverage",
  );
  createRailwayDatabase(
    join(workspace, databaseName),
    [
      ...sections,
      {
        code: "893000",
        rank: 2,
        name: "Épinay",
        hasGeometry: 0,
        gaiaId: null,
        railwayType: null,
      },
    ],
    points,
  );
  writeFileSync(join(workspace, geometryName), JSON.stringify(geojson));
  const changed = structuredClone(geojson);
  changed.features[0].properties.lib_ligne = "Different name";
  writeFileSync(join(workspace, "mismatched.geojson"), JSON.stringify(changed));
  check({ ...synthetic, cases }, "fixture");
  const generated = deterministicCases();
  check({ ...synthetic, cases: generated }, "differential");
  console.log(
    `Passed ${cases.length} expected fixtures and ${generated.length} deterministic cases across ${operations.length} operations`,
  );
  if (process.argv[2]) checkPinned(resolve(process.argv[2]));
} finally {
  rmSync(workspace, { force: true, recursive: true });
}
