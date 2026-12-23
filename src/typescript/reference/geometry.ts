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

/** Report the failed coordinate component while validating a geometry. */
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

/** Require enough positions for a line before validating its individual coordinates. */
function requireLineCoordinates(
  value: unknown,
  context: string,
): asserts value is readonly GeoJsonPosition[] {
  if (!Array.isArray(value) || value.length < 2) {
    throw new Error(`${context} must contain at least two positions`);
  }

  for (const [index, position] of value.entries()) {
    requirePosition(position, `${context}[${index}]`);
  }
}

/** Validate the supported line geometries before publishing them. */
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

    for (const [index, line] of value.coordinates.entries()) {
      requireLineCoordinates(line, `${context} coordinates[${index}]`);
    }
    return;
  }

  throw new Error(`${context} must be a LineString or MultiLineString`);
}

/** Cross-check a GeoJSON feature and its metadata against the canonical section identity. */
function decodeRailwayFeature(
  value: unknown,
  index: number,
  inputKind: "source" | "canonical",
): {
  id: string;
  geometry: RailwayGeometry;
  section: RailwaySectionWithGeometry;
} {
  const context = `Railway feature ${index}`;
  if (
    !isRecord(value) ||
    value.type !== "Feature" ||
    !isRecord(value.properties)
  ) {
    throw new Error(`${context} must be a GeoJSON feature with properties`);
  }

  const { geometry, properties } = value;
  requireGeometry(geometry, context);
  const code = requireCanonicalLineCode(
    properties.code_ligne,
    `${context} code_ligne`,
  );
  const rank = requirePositiveInteger(
    properties.rg_troncon,
    `${context} rg_troncon`,
  );
  const id = new RailwaySectionId(code, rank).value;
  const isSourceAsset = inputKind === "source";
  const requiresId = !isSourceAsset || value.id !== undefined;
  if (requiresId && value.id !== id) {
    throw new Error(
      isSourceAsset
        ? `${context} contains an invalid existing id`
        : `${context} id must be ${id}`,
    );
  }
  for (const property of Object.keys(properties)) {
    const isKnownProperty = RAILWAY_PROPERTIES.includes(property);
    const isRemovableProperty =
      isSourceAsset && REMOVED_PROPERTIES.has(property);
    if (!isKnownProperty && !isRemovableProperty) {
      throw new Error(`${context} contains unexpected property ${property}`);
    }
  }

  const section = Object.freeze({
    code,
    gaiaId: requireNonEmptyString(properties.idgaia, `${context} idgaia`),
    hasGeometry: 1 as const,
    name: requireNonEmptyString(properties.lib_ligne, `${context} lib_ligne`),
    railwayType: requireNonEmptyString(
      properties.type_ligne,
      `${context} type_ligne`,
    ),
    rank,
  });
  return { id, geometry, section };
}

/** Build the published geometry feature with the fields consumers use. */
function normalizedFeature({
  id,
  geometry,
  section,
}: ReturnType<typeof decodeRailwayFeature>): RailwayFeature {
  return Object.freeze({
    type: "Feature",
    geometry,
    properties: Object.freeze({
      type_ligne: section.railwayType,
      idgaia: section.gaiaId,
      code_ligne: section.code,
      lib_ligne: section.name,
      rg_troncon: section.rank,
    }),
    id,
  });
}

/** Reject invalid GeoJSON envelopes before decoding individual features. */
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

/** Decode each feature and enforce unique canonical section identities. */
function decodeRailwayFeatures(
  value: unknown,
  inputKind: "source" | "canonical",
): readonly ReturnType<typeof decodeRailwayFeature>[] {
  requireFeatureCollection(value);
  const ids = new Set<string>();
  const features: ReturnType<typeof decodeRailwayFeature>[] = [];
  for (const [index, feature] of value.features.entries()) {
    const decoded = decodeRailwayFeature(feature, index, inputKind);
    if (ids.has(decoded.id)) {
      throw new Error(`Duplicate railway section ${decoded.id}`);
    }
    ids.add(decoded.id);
    features.push(decoded);
  }
  return features;
}

/** Publish canonical line features and remove source fields superseded by geometry. */
export function normalizeRailwayGeoJson(value: unknown): NormalizedRailwayData {
  const decoded = decodeRailwayFeatures(value, "source");
  const geojson: RailwayFeatureCollection = Object.freeze({
    type: "FeatureCollection",
    features: Object.freeze(decoded.map(normalizedFeature)),
  });
  return Object.freeze({
    geojson,
    sections: Object.freeze(
      decoded.map(
        /** Extract validated section metadata for the database build. */ ({
          section,
        }: {
          id: string;
          geometry: RailwayGeometry;
          section: RailwaySectionWithGeometry;
        }): RailwaySectionWithGeometry => section,
      ),
    ),
  });
}

/** Extract the metadata used to check the SQLite snapshot against GeoJSON. */
export function parseRailwaySections(
  value: unknown,
): readonly RailwaySectionWithGeometry[] {
  return decodeRailwayFeatures(value, "canonical").map(
    /** Extract the validated sections for offline consistency checks. */ ({
      section,
    }: {
      id: string;
      geometry: RailwayGeometry;
      section: RailwaySectionWithGeometry;
    }): RailwaySectionWithGeometry => section,
  );
}
