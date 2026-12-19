import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import * as ids from "@arow/contract/domain/line-code";
import * as pk from "@arow/contract/domain/kilometric-position";
import * as input from "@arow/contract/domain/milestone-input";
import * as angle from "@arow/contract/geography/angle";
import * as format from "@arow/contract/geography/location-format";
import * as viewport from "@arow/contract/geography/viewport";
import * as positions from "@arow/contract/geography/geojson-position";
import * as records from "@arow/contract/reference/records";
import * as visibility from "@arow/contract/reference/milestone-visibility-class";
import * as maps from "@arow/contract/reference/feature-decoding";
import * as geometry from "@arow/contract/reference/geometry";
import * as search from "@arow/contract/reference/railway-search";
import * as repository from "@arow/contract/reference/repository";
import { normalizeSearchText } from "@arow/contract/reference/search-text";
import { createGeographicCoordinates } from "@arow/contract/coordinates";
import { Railway } from "@arow/contract/domain/railway";
import { RailwaySectionId } from "@arow/contract/domain/railway-section-id";
import { MilestoneId } from "@arow/contract/domain/milestone-id";
import { Milestone } from "@arow/contract/domain/milestone";
import { areValidRecordedSectionEndpoints } from "@arow/contract/domain/railway-section-endpoints";
import {
  milestoneFromDatabaseRow,
  milestoneRowsToBounds,
} from "@arow/contract/reference/milestone-mapper";
import { milestoneRowsToNeighbours } from "@arow/contract/reference/milestone-neighbours-mapper";
import { searchableSectionRowsToRailways } from "@arow/contract/reference/railway-mapper";
import { validateBundledRailwayAssets } from "@arow/contract/node/snapshot/asset-validation";
import { validateRailwayDatabase } from "@arow/contract/node/snapshot/database-validation";
import { EXPECTED_RAILWAY_SNAPSHOT } from "@arow/contract/node/snapshot/configuration";

const ajv = new Ajv({ strict: true });
addFormats(ajv);
const railwaySchema = JSON.parse(
  readFileSync(new URL("../schemas/railway-v1.schema.json", import.meta.url)),
);
const exchangeSchema = JSON.parse(
  readFileSync(new URL("../schemas/exchange-v1.schema.json", import.meta.url)),
);
const exchange = ajv.addSchema(railwaySchema).compile(exchangeSchema);
const railwayWire = ajv.getSchema(railwaySchema.$id);
const sectionId = (code, rank) => new RailwaySectionId(code, rank);
const pointId = (code, rank, position) =>
  new MilestoneId(sectionId(code, rank), position);
const point = (milestone) => milestone?.toGeoJSON() ?? null;
const section = (value) =>
  value === undefined
    ? null
    : {
        id: value.id.value,
        name: value.name,
        geometry: value.geometry,
        range: value.milestoneRange ?? null,
      };
const line = (railway) => ({
  code: railway.code,
  name: railway.name,
  sections: railway.sections.map(section),
});
const bounds = (value) => ({
  first: point(value.first),
  last: point(value.last),
});
const neighbours = (value) =>
  value === undefined
    ? null
    : {
        current: point(value.current),
        previous: point(value.previous),
        next: point(value.next),
        positionInSection: value.positionInSection,
        total: value.total,
      };
const makeLines = (values) =>
  values.map(
    ([code, name]) =>
      new Railway({
        code,
        name,
        sections: [{ sectionRank: 1, geometry: { status: "absent" } }],
      }),
  );
const request = JSON.parse(readFileSync(0, "utf8"), (_key, value) =>
  value?.$number === "-0" ? -0 : value,
);
const databasePath = join(request.bundle, "railway_reference.sqlite");
const geojsonPath = join(request.bundle, "lignes-par-type.geojson");
const expectedSnapshot = request.summary ?? EXPECTED_RAILWAY_SNAPSHOT;
const database = new DatabaseSync(databasePath, { readOnly: true });
const db = {
  async getAllAsync(sql, ...params) {
    return database.prepare(sql).all(...params);
  },
  async getFirstAsync(sql, ...params) {
    return database.prepare(sql).get(...params) ?? null;
  },
};
const operations = {
  line_code: ids.canonicalRailwayLineCode,
  is_line_code: ids.isCanonicalRailwayLineCode,
  section_id: (...args) => sectionId(...args).value,
  section_rank: (rank) => Number.isSafeInteger(rank) && rank > 0,
  milestone_id: (...args) => pointId(...args).value,
  valid_position: pk.isKilometricPosition,
  parse_pk: pk.parseMilestoneLabel,
  parse_input_label: pk.parseMilestoneInputLabel,
  label_matches: pk.isMilestoneLabelForPosition,
  paste_pk: input.parsePastedMilestone,
  sanitize: input.sanitizeMilestonePart,
  validate_pk: (range, ...args) =>
    input.validateMilestoneInput(range ?? undefined, ...args),
  step_pk: (range, ...args) =>
    input.stepMilestoneKilometer(range ?? undefined, ...args),
  degrees: angle.normalizeDegrees,
  longitude: angle.normalizeLongitude,
  viewport: viewport.normalizedViewportBounds,
  valid_viewport: viewport.hasValidViewportBounds,
  coordinates: createGeographicCoordinates,
  position_issue: positions.geoJsonPositionIssue,
  coordinates_from_position: positions.geographicCoordinatesFromPosition,
  format_coordinate: format.formatCoordinate,
  format_coordinates: format.formatGeographicCoordinates,
  format_location: format.formatLocationDescriptor,
  visibility_class: visibility.milestoneVisibilityClassForPosition,
  is_visibility_class: visibility.isMilestoneVisibilityClass,
  display_classes: () => visibility.MILESTONE_DISPLAY_CLASSES,
  endpoints: (first, last, count) =>
    areValidRecordedSectionEndpoints([first, last], count),
  point_row: records.decodeKilometricPointDatabaseRow,
  section_row: records.decodeRailwaySectionDatabaseRow,
  map_point: (row, context) => point(milestoneFromDatabaseRow(row, context)),
  map_bounds: (rows) => bounds(milestoneRowsToBounds(rows)),
  map_neighbours: (...args) => neighbours(milestoneRowsToNeighbours(...args)),
  map_catalogue: (rows) => searchableSectionRowsToRailways(rows).map(line),
  decode_milestone: (feature) => point(maps.milestoneFromFeature(feature)),
  decode_section: (feature) => section(maps.railwayFromFeature(feature)),
  encode_milestone: (id, coordinates, label) =>
    point(new Milestone({ id: pointId(...id), coordinates, label })),
  normalize_geojson: geometry.normalizeRailwayGeoJson,
  parse_geojson: geometry.parseRailwaySections,
  normalize_text: normalizeSearchText,
  query_ready: search.isRailwayQueryReady,
  sort_name: (lines) =>
    search.sortRailwaysByName(makeLines(lines)).map(({ code }) => code),
  sort_code: (lines) =>
    search.sortRailwaysByCode(makeLines(lines)).map(({ code }) => code),
  search: (lines, query, limit) =>
    search
      .searchRailways(makeLines(lines), query, limit)
      .map(({ code }) => code),
  find_milestone: async (...args) =>
    point(await repository.findMilestone(db, pointId(...args))),
  find_bounds: async (...args) =>
    bounds(await repository.findRailwayMilestoneBounds(db, sectionId(...args))),
  find_neighbours: async (...args) =>
    neighbours(await repository.findMilestoneNeighbours(db, pointId(...args))),
  find_visible: async (...args) =>
    (await repository.findVisibleMilestones(db, ...args)).map(point),
  load_catalogue: async () =>
    search
      .sortRailwaysByName(await repository.loadSearchableRailways(db))
      .map(line),
  search_catalogue: async (query) =>
    search
      .searchRailways(await repository.loadSearchableRailways(db), query)
      .map(({ code }) => code),
  validate_database: () =>
    validateRailwayDatabase(databasePath, expectedSnapshot),
  validate_assets: (file) =>
    validateBundledRailwayAssets({
      databasePath,
      geojsonPath: file ? join(request.bundle, file) : geojsonPath,
      expectedSnapshot,
    }),
  railway_wire: (value) => railwayWire(value),
  exchange_wire: (value) => exchange(value),
};

function encode(value) {
  if (typeof value !== "number") return value === undefined ? null : value;
  if (Object.is(value, -0)) return { $number: "-0" };
  return Number.isFinite(value) ? value : { $number: String(value) };
}

const errors = { validate_database: "database" };
try {
  const results = [];
  for (const { operation, args } of request.cases) {
    if (!(operation in operations))
      throw new Error(`Unknown operation ${operation}`);
    try {
      results.push({ value: (await operations[operation](...args)) ?? null });
    } catch (error) {
      const match = /^Railway (GeoJSON|SQLite) asset/.exec(error.message);
      results.push({ error: match?.[1] ?? errors[operation] ?? "invalid" });
    }
  }
  process.stdout.write(
    JSON.stringify(
      { operations: Object.keys(operations).sort(), results },
      (_key, value) => encode(value),
    ),
  );
} finally {
  database.close();
}
