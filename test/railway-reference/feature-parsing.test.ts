import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import { MilestoneId } from "../../src/typescript/domain/milestone-id.ts";
import { Milestone } from "../../src/typescript/domain/milestone.ts";
import { RailwaySectionId } from "../../src/typescript/domain/railway-section-id.ts";
import {
  milestoneFromFeature,
  railwayFromFeature,
} from "../../src/typescript/reference/feature-decoding.ts";
import { parseRailwaySections } from "../../src/typescript/reference/geometry.ts";

const milestone = new Milestone({
  id: new MilestoneId(new RailwaySectionId("001000", 1), 241000),
  label: "241+000",
  coordinates: { longitude: 4.86, latitude: 45.74 },
});
const point = milestone.toGeoJSON();
const railway = {
  type: "Feature",
  id: "340311:1",
  geometry: {
    type: "LineString",
    coordinates: [
      [1.12, 49.43],
      [1.1, 49.44],
    ],
  },
  properties: {
    code_ligne: "340311",
    rg_troncon: 1,
    idgaia: "gaia",
    lib_ligne: "Raccordement",
    type_ligne: "Raccordement",
  },
};

test("parses milestone identity, metadata and altitude without changing coordinates", () => {
  assert.equal(milestoneFromFeature(point)?.id.value, milestone.id.value);
  assert.deepEqual(
    milestoneFromFeature({
      ...point,
      geometry: { type: "Point", coordinates: [4.86, 45.74, 172] },
    })?.coordinates,
    milestone.coordinates,
  );
});

each([
  { ...point, id: "wrong-id" },
  { ...point, id: undefined },
  { ...point, id: 241000 },
  { ...point, properties: { ...point.properties, lineCode: 1000 } },
  { ...point, properties: { ...point.properties, sectionRank: 0 } },
  { ...point, properties: { ...point.properties, label: "240+000" } },
  { ...point, properties: { ...point.properties, label: "" } },
  { ...point, properties: { ...point.properties, label: 241000 } },
  { ...point, properties: { ...point.properties, positionMeters: "241000" } },
  { ...point, properties: { ...point.properties, positionMeters: -1 } },
  { ...point, properties: { ...point.properties, positionMeters: 241000.5 } },
  {
    ...point,
    id: "001000:1:9007199254740992",
    properties: {
      ...point.properties,
      label: "9007199254740+992",
      positionMeters: Number.MAX_SAFE_INTEGER + 1,
    },
  },
  { ...point, properties: null },
  { ...point, geometry: { type: "Point" as const, coordinates: [181, 45] } },
  {
    ...point,
    geometry: {
      type: "LineString" as const,
      coordinates: [
        [4, 45],
        [5, 46],
      ],
    },
  },
])("ignores malformed milestone %#", (feature) => {
  assert.equal(milestoneFromFeature(feature), undefined);
});

test("parses railway metadata independently of removed geometry PK labels", () => {
  const section = railwayFromFeature(railway);
  assert.equal(section?.id.value, "340311:1");
  assert.equal(section?.name, "Raccordement");
  assert.deepEqual(section?.geometry, {
    status: "present",
    gaiaId: "gaia",
    railwayType: "Raccordement",
  });
});

each([
  { ...railway, id: "wrong-id" },
  { ...railway, id: undefined },
  { ...railway, id: 340311 },
  { ...railway, properties: { ...railway.properties, code_ligne: "34031" } },
  { ...railway, properties: { ...railway.properties, rg_troncon: "1" } },
  { ...railway, properties: { ...railway.properties, idgaia: "" } },
  { ...railway, properties: { ...railway.properties, idgaia: " " } },
  { ...railway, properties: { ...railway.properties, lib_ligne: "" } },
  { ...railway, properties: { ...railway.properties, lib_ligne: "\t\u00a0" } },
  { ...railway, properties: { ...railway.properties, type_ligne: null } },
  { ...railway, properties: { ...railway.properties, type_ligne: "\u3000" } },
  { ...railway, geometry: point.geometry },
])("ignores malformed railway %#", (feature) => {
  assert.equal(railwayFromFeature(feature), undefined);
});

test("preserves whitespace around valid railway metadata", () => {
  const section = railwayFromFeature({
    ...railway,
    properties: {
      ...railway.properties,
      lib_ligne: " Raccordement ",
      idgaia: "\tgaia ",
      type_ligne: " Raccordement\u00a0",
    },
  });
  assert.equal(section?.name, " Raccordement ");
  assert.deepEqual(section?.geometry, {
    status: "present",
    gaiaId: "\tgaia ",
    railwayType: " Raccordement\u00a0",
  });
});

test("accepts a rendered line without the coordinates required by reference GeoJSON", () => {
  const rendered = {
    ...railway,
    geometry: { type: "MultiLineString" },
    properties: { ...railway.properties, renderedOnly: true },
  };
  assert.equal(railwayFromFeature(rendered)?.id.value, railway.id);
  assert.throws(
    () =>
      parseRailwaySections({ type: "FeatureCollection", features: [rendered] }),
    /must contain line coordinates/,
  );
});

test("rejects malformed altitude and missing geometries on map hits", () => {
  for (const altitude of [NaN, Infinity, "172", null]) {
    assert.equal(
      milestoneFromFeature({
        ...point,
        geometry: { type: "Point", coordinates: [4.86, 45.74, altitude] },
      }),
      undefined,
    );
  }
  assert.equal(milestoneFromFeature({ ...point, geometry: null }), undefined);
});
