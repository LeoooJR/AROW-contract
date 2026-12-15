import {
  requireCanonicalLineCode,
  requireNonEmptyString,
  requirePositiveInteger,
} from "./geometry-validation.ts";
import { geoJsonPositionIssue } from "../geography/geojson-position.ts";
import { RailwaySectionId } from "../domain/railway-section-id.ts";
import { isRecord } from "../value-validation.ts";
import type {
  GeoJsonPosition,
  NormalizedRailwayData,
  RailwayFeature,
  RailwayFeatureCollection,
  RailwayGeometry,
  RailwaySectionWithGeometry,
} from "./geometry-types.ts";

const RAILWAY_PROPERTIES = Object.freeze([
  "type_ligne",
  "idgaia",
  "code_ligne",
  "lib_ligne",
  "rg_troncon",
]);
const REMOVED_PROPERTIES = new Set([
  "pkd",
  "pkf",
  "x_d_l93",
  "y_d_l93",
  "x_f_l93",
  "y_f_l93",
  "x_d_wgs84",
  "y_d_wgs84",
  "x_f_wgs84",
  "y_f_wgs84",
  "c_geo_d",
  "c_geo_f",
  "geo_point_2d",
]);

function requirePosition(
  value: unknown,
  context: string,
): asserts value is GeoJsonPosition {
  const issue = geoJsonPositionIssue(value);
  switch (issue) {
    case "position":
      throw new Error(`${context} must be a GeoJSON position`);
    case "longitude":
    case "latitude":
      throw new Error(`${context} ${issue} is outside its geographic range`);
    case "altitude":
      throw new Error(`${context} altitude must be finite`);
    case undefined:
      return;
  }
}

function requireLineCoordinates(
  value: unknown,
  context: string,
): asserts value is readonly GeoJsonPosition[] {
  if (!Array.isArray(value) || value.length < 2) {
    throw new Error(`${context} must contain at least two positions`);
  }

  value.forEach((position, index) => {
    requirePosition(position, `${context}[${index}]`);
  });
}

function requireGeometry(
  value: unknown,
  context: string,
): asserts value is RailwayGeometry {
  if (!isRecord(value)) {
    throw new Error(`${context} must contain a geometry`);
  }

  if (value.type === "LineString") {
    requireLineCoordinates(value.coordinates, `${context} coordinates`);
    return;
  }

  if (value.type === "MultiLineString") {
    if (!Array.isArray(value.coordinates) || value.coordinates.length === 0) {
      throw new Error(`${context} must contain line coordinates`);
    }

    value.coordinates.forEach((line, index) => {
      requireLineCoordinates(line, `${context} coordinates[${index}]`);
    });
    return;
  }

  throw new Error(`${context} must be a LineString or MultiLineString`);
}

function railwaySectionFromFeature(
  value: unknown,
  index: number,
  allowSourceProperties = false,
): RailwaySectionWithGeometry {
  const context = `Railway feature ${index}`;
  if (
    !isRecord(value) ||
    value.type !== "Feature" ||
    !isRecord(value.properties)
  ) {
    throw new Error(`${context} must be a GeoJSON feature with properties`);
  }

  requireGeometry(value.geometry, context);
  const properties = value.properties;
  const code = requireCanonicalLineCode(
    properties.code_ligne,
    `${context} code_ligne`,
  );
  const rank = requirePositiveInteger(
    properties.rg_troncon,
    `${context} rg_troncon`,
  );
  const id = new RailwaySectionId(code, rank).value;
  if (value.id !== id) {
    throw new Error(`${context} id must be ${id}`);
  }
  for (const property of Object.keys(properties)) {
    if (
      !RAILWAY_PROPERTIES.includes(property) &&
      !(allowSourceProperties && REMOVED_PROPERTIES.has(property))
    ) {
      throw new Error(`${context} contains unexpected property ${property}`);
    }
  }

  return Object.freeze({
    code,
    gaiaId: requireNonEmptyString(properties.idgaia, `${context} idgaia`),
    hasGeometry: 1,
    name: requireNonEmptyString(properties.lib_ligne, `${context} lib_ligne`),
    railwayType: requireNonEmptyString(
      properties.type_ligne,
      `${context} type_ligne`,
    ),
    rank,
  });
}

function normalizedFeature(value: unknown, index: number): RailwayFeature {
  const context = `Railway feature ${index}`;
  if (!isRecord(value) || !isRecord(value.properties)) {
    throw new Error(`${context} must be a GeoJSON feature with properties`);
  }
  const normalizedId = new RailwaySectionId(
    requireCanonicalLineCode(
      value.properties.code_ligne,
      `${context} code_ligne`,
    ),
    requirePositiveInteger(
      value.properties.rg_troncon,
      `${context} rg_troncon`,
    ),
  ).value;
  const section = railwaySectionFromFeature(
    {
      ...value,
      id: normalizedId,
    },
    index,
    true,
  );
  requireGeometry(value.geometry, context);
  if (value.id !== undefined && value.id !== normalizedId) {
    throw new Error(`${context} contains an invalid existing id`);
  }

  return Object.freeze({
    type: "Feature",
    geometry: value.geometry,
    properties: Object.freeze({
      type_ligne: section.railwayType,
      idgaia: section.gaiaId,
      code_ligne: section.code,
      lib_ligne: section.name,
      rg_troncon: section.rank,
    }),
    id: normalizedId,
  });
}

function requireFeatureCollection(value: unknown): asserts value is Readonly<{
  type: "FeatureCollection";
  features: readonly unknown[];
}> {
  if (!isRecord(value) || value.type !== "FeatureCollection") {
    throw new Error("Railway GeoJSON must be a FeatureCollection");
  }
  if (!Array.isArray(value.features)) {
    throw new Error("Railway GeoJSON features must be an array");
  }
}

function requireUniqueSections(
  sections: readonly RailwaySectionWithGeometry[],
): void {
  const ids = new Set<string>();
  for (const section of sections) {
    const id = new RailwaySectionId(section.code, section.rank).value;
    if (ids.has(id)) {
      throw new Error(`Duplicate railway section ${id}`);
    }
    ids.add(id);
  }
}

export function normalizeRailwayGeoJson(value: unknown): NormalizedRailwayData {
  requireFeatureCollection(value);
  const features = value.features.map(normalizedFeature);
  const geojson: RailwayFeatureCollection = Object.freeze({
    type: "FeatureCollection",
    features: Object.freeze(features),
  });
  const sections = features.map((feature, index) =>
    railwaySectionFromFeature(feature, index),
  );
  requireUniqueSections(sections);
  return Object.freeze({
    geojson,
    sections: Object.freeze(sections),
  });
}

export function parseRailwaySections(
  value: unknown,
): readonly RailwaySectionWithGeometry[] {
  requireFeatureCollection(value);

  const sections = value.features.map((feature, index) =>
    railwaySectionFromFeature(feature, index),
  );
  requireUniqueSections(sections);

  return sections;
}
