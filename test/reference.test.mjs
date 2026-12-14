import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { parseMilestoneCsv } from "../dist/preparation/import/csv.js";
import { completeRailwaySections, createRailwayDatabase } from "../dist/preparation/import/database.js";
import { buildSnapshot } from "../dist/preparation/import/setup.js";
import { validateRailwayDatabase } from "../dist/preparation/snapshot/database-validation.js";
import { normalizeRailwayGeoJson, parseRailwaySections } from "../dist/reference/geometry.js";
import {
  FIND_CURRENT_MILESTONE_QUERY,
  FIND_MILESTONE_QUERY,
  FIND_NEXT_MILESTONE_QUERY,
  FIND_PREVIOUS_MILESTONE_QUERY,
  FIND_RAILWAY_MILESTONE_BOUNDS_QUERY,
  LOAD_SEARCHABLE_RAILWAYS_QUERY,
} from "../dist/reference/queries.js";

const header = "TYPE_REPER;PK;LIGNE;CODE_LIGNE;RG_TRONCON;latitude;longitude";
const csv = (...rows) => Buffer.from([header, ...rows, ""].join("\r\n"), "latin1");
const feature = (rank) => ({
  type: "Feature",
  properties: { code_ligne: "001000", rg_troncon: rank, idgaia: "synthetic-gaia", type_ligne: "Test", lib_ligne: "Ligne de test" },
  geometry: { type: "LineString", coordinates: [[2,48],[3,49]] },
});

test("source rows become same-section search, bounds and navigation results", () => {
  const { milestones, skipped, duplicates } = parseMilestoneCsv(csv(
    "Hectomètre;001+100;001000-1;1000;1;48,5;2,5",
    "Kilomètre;1+100;001000-1;1000;1;49;3",
    "Kilomètre;001+000;001000-1;1000;1;48;2",
    "Autre;000+052;001000-2;1000;;48;2",
    "Autre;D+841;001000-1;1000;1;48;2",
  ));
  assert.equal(duplicates[0].id, "001000:1:1100");
  assert.equal(duplicates[0].discarded.lineNumber, 3);
  assert.equal(skipped[0].label, "D+841");
  const { geojson, sections } = normalizeRailwayGeoJson({ type: "FeatureCollection", features: [feature(1), feature(3)] });
  assert.equal(geojson.features[0].id, "001000:1");
  assert.deepEqual(parseRailwaySections(geojson), sections);
  const completed = completeRailwaySections(sections, milestones);
  assert.equal(completed[1].hasGeometry, 0);
  assert.equal(completed[1].name, completed[0].name);

  const dir = mkdtempSync(join(tmpdir(), "arow-reference-"));
  const file = join(dir, "reference.sqlite");
  try {
    createRailwayDatabase(file, completed, milestones);
    validateRailwayDatabase(file, {
      duplicateMilestoneCount: 1, fallbackSectionCount: 1, geometryCount: 2,
      geometryWithoutMilestoneCount: 1, milestoneCount: 3, railwaySectionCount: 3,
      skippedMilestoneCount: 1,
    });
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const current = db.prepare(FIND_CURRENT_MILESTONE_QUERY).get("001000", 1, 1100);
      assert.equal(current.latitude, 48.5);
      assert.equal(current.label, "001+100");
      assert.equal(current.total, 2);
      assert.equal(current.position_in_section, 2);
      assert.equal(current.visibility_class, 2);
      assert.equal(db.prepare(FIND_PREVIOUS_MILESTONE_QUERY).get("001000", 1, 1100).position_m, 1000);
      assert.equal(db.prepare(FIND_NEXT_MILESTONE_QUERY).get("001000", 1, 1100), undefined);
      assert.equal(db.prepare(FIND_MILESTONE_QUERY).get("001000", 1, 1050), undefined);
      assert.deepEqual(db.prepare(LOAD_SEARCHABLE_RAILWAYS_QUERY).all().map(row => row.rg_troncon), [1, 2]);
      assert.deepEqual(db.prepare(FIND_RAILWAY_MILESTONE_BOUNDS_QUERY).all("001000", 1).map(row => row.position_m), [1000, 1100]);
      assert.deepEqual(db.prepare(FIND_RAILWAY_MILESTONE_BOUNDS_QUERY).all("001000", 2).map(row => row.position_m), [52]);
      assert.deepEqual(db.prepare(FIND_RAILWAY_MILESTONE_BOUNDS_QUERY).all("001000", 3), []);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects inconsistent source keys and malformed geometry", () => {
  assert.throws(() => parseMilestoneCsv(csv("Autre;001+052;001000-2;1000;1;48;2")), /same rank/);
  assert.throws(() => normalizeRailwayGeoJson({ type: "FeatureCollection", features: [feature(1), feature(1)] }), /Duplicate railway section/);
  const bad = feature(1);
  bad.geometry.coordinates[0][0] = 181;
  assert.throws(() => normalizeRailwayGeoJson({ type: "FeatureCollection", features: [bad] }), /longitude/);
});

test("failed offline pin verification leaves no partial bundle or staging directory", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arow-pins-"));
  try {
    writeFileSync(join(dir, "lignes-par-type.geojson"), "{}");
    writeFileSync(join(dir, "referentiel_pk_gps.csv"), csv());
    const outputDirectory = join(dir, "bundle");
    await assert.rejects(() => buildSnapshot({ outputDirectory, sourceDirectory: dir }), /checksum mismatch/);
    assert.deepEqual(readdirSync(dir).sort(), ["lignes-par-type.geojson", "referentiel_pk_gps.csv"]);
    await assert.rejects(() => buildSnapshot({ outputDirectory: dir, sourceDirectory: dir }), /already exists/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
