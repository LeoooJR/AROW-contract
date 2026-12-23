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
const sectionId =
  /** Construct the portable section key used by the fixture operations. */ (
    code,
    rank,
  ) => new RailwaySectionId(code, rank);
const pointId =
  /** Construct an exact milestone identity from the fixture’s section and PK. */ (
    code,
    rank,
    position,
  ) => new MilestoneId(sectionId(code, rank), position);
const point =
  /** Normalize absent point results to the shared JSON null representation. */ (
    milestone,
  ) => milestone?.toGeoJSON() ?? null;
const section =
  /** Encode a section with the nullable range used for parity comparisons. */ (
    value,
  ) =>
    value === undefined
      ? null
      : {
          id: value.id.value,
          name: value.name,
          geometry: value.geometry,
          range: value.milestoneRange ?? null,
        };
const line =
  /** Encode a catalogue entry without retaining the parent references on its sections. */ (
    railway,
  ) => ({
    code: railway.code,
    name: railway.name,
    sections: railway.sections.map(section),
  });
const bounds =
  /** Expose the two endpoint features in the shared comparison shape. */ (
    value,
  ) => ({
    first: point(value.first),
    last: point(value.last),
  });
const neighbours =
  /** Expose adjacent features and the current position in the section. */ (
    value,
  ) =>
    value === undefined
      ? null
      : {
          current: point(value.current),
          previous: point(value.previous),
          next: point(value.next),
          positionInSection: value.positionInSection,
          total: value.total,
        };
const makeLines =
  /** Construct minimal valid railway entries from fixture codes and names. */ (
    values,
  ) =>
    values.map(
      /** Attach a placeholder section to make each fixture railway searchable. */ ([
        code,
        name,
      ]) =>
        new Railway({
          code,
          name,
          sections: [{ sectionRank: 1, geometry: { status: "absent" } }],
        }),
    );
const request = JSON.parse(
  readFileSync(0, "utf8"),
  /** Recover the negative zero marker from the parity request. */ (
    _key,
    value,
  ) => (value?.$number === "-0" ? -0 : value),
);
const databasePath = join(request.bundle, "railway_reference.sqlite");
const geojsonPath = join(request.bundle, "lignes-par-type.geojson");
const expectedSnapshot = request.summary ?? EXPECTED_RAILWAY_SNAPSHOT;
const database = new DatabaseSync(databasePath, { readOnly: true });
const db = {
  /** Adapt the repository’s SQLite interface to the Node database used by parity checks. */
  async getAllAsync(sql, ...params) {
    return database.prepare(sql).all(...params);
  },
  /** Normalize Node’s missing query row to the null expected by the repository. */
  async getFirstAsync(sql, ...params) {
    return database.prepare(sql).get(...params) ?? null;
  },
};
const operations = {
  line_code: ids.canonicalRailwayLineCode,
  is_line_code: ids.isCanonicalRailwayLineCode,
  section_id:
    /** Expose the canonical section identity to the fixture comparison. */ (
      code,
      rank,
    ) => sectionId(code, rank).value,
  section_rank:
    /** Compare positive section ranks using the same numeric constraints as the domain key. */ (
      rank,
    ) => Number.isSafeInteger(rank) && rank > 0,
  milestone_id:
    /** Expose the canonical milestone identity to the fixture comparison. */ (
      code,
      rank,
      position,
    ) => pointId(code, rank, position).value,
  valid_position: pk.isKilometricPosition,
  parse_pk: pk.parseMilestoneLabel,
  parse_input_label: pk.parseMilestoneInputLabel,
  label_matches: pk.isMilestoneLabelForPosition,
  paste_pk: input.parsePastedMilestone,
  sanitize: input.sanitizeMilestonePart,
  validate_pk:
    /** Classify fixture input against the decoded section limits. */ (
      range,
      kilometer,
      metric,
    ) => input.validateMilestoneInput(range ?? undefined, kilometer, metric),
  step_pk: /** Build the input record needed to step a fixture PK. */ (
    range,
    value,
    direction,
  ) => input.stepMilestoneKilometer(range ?? undefined, value, direction),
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
  display_classes:
    /** Expose the map zoom policy to the fixture comparison. */ () =>
      visibility.MILESTONE_DISPLAY_CLASSES,
  endpoints:
    /** Adapt separate fixture endpoint values to the TypeScript tuple. */ (
      first,
      last,
      count,
    ) => areValidRecordedSectionEndpoints([first, last], count),
  point_row: records.decodeKilometricPointDatabaseRow,
  section_row: records.decodeRailwaySectionDatabaseRow,
  map_point:
    /** Compare a database point in its portable feature representation. */ (
      row,
      context,
    ) => point(milestoneFromDatabaseRow(row, context)),
  map_bounds: /** Encode boundary rows for fixture comparison. */ (rows) =>
    bounds(milestoneRowsToBounds(rows)),
  map_neighbours:
    /** Compare neighbouring point rows using the shared response shape. */ (
      current,
      previous,
      following,
    ) => neighbours(milestoneRowsToNeighbours(current, previous, following)),
  map_catalogue: /** Encode the catalogue assembled from fixture rows. */ (
    rows,
  ) => searchableSectionRowsToRailways(rows).map(line),
  decode_milestone:
    /** Compare point decoding and canonical re-encoding in one fixture. */ (
      feature,
    ) => point(maps.milestoneFromFeature(feature)),
  decode_section: /** Translate a rendered section to the comparison shape. */ (
    feature,
  ) => section(maps.railwayFromFeature(feature)),
  encode_milestone:
    /** Build a domain point from the fixture's identity, coordinates and label. */ (
      id,
      coordinates,
      label,
    ) => point(new Milestone({ id: pointId(...id), coordinates, label })),
  normalize_geojson: geometry.normalizeRailwayGeoJson,
  parse_geojson: geometry.parseRailwaySections,
  normalize_text: normalizeSearchText,
  query_ready: search.isRailwayQueryReady,
  sort_name: /** Compare catalogue name order using stable line identities. */ (
    lines,
  ) =>
    search
      .sortRailwaysByName(makeLines(lines))
      .map(/** Compare the identities in result order. */ ({ code }) => code),
  sort_code: /** Compare catalogue code order using stable line identities. */ (
    lines,
  ) =>
    search
      .sortRailwaysByCode(makeLines(lines))
      .map(/** Compare the identities in result order. */ ({ code }) => code),
  search:
    /** Compare search ranking without including generated fixture sections. */ (
      lines,
      query,
      limit,
    ) =>
      search
        .searchRailways(makeLines(lines), query, limit)
        .map(/** Compare the identities in result order. */ ({ code }) => code),
  find_milestone:
    /** Compare exact lookup against the open reference bundle. */ async (
      code,
      rank,
      position,
    ) =>
      point(await repository.findMilestone(db, pointId(code, rank, position))),
  find_bounds:
    /** Compare the recorded bounds of a section in the open bundle. */ async (
      code,
      rank,
    ) =>
      bounds(
        await repository.findRailwayMilestoneBounds(db, sectionId(code, rank)),
      ),
  find_neighbours:
    /** Compare neighbour lookup against the open reference bundle. */ async (
      code,
      rank,
      position,
    ) =>
      neighbours(
        await repository.findMilestoneNeighbours(
          db,
          pointId(code, rank, position),
        ),
      ),
  find_visible:
    /** Compare points selected by the viewport and zoom policy. */ async (
      bounds,
      classes,
    ) =>
      (await repository.findVisibleMilestones(db, bounds, classes)).map(point),
  load_catalogue:
    /** Compare the persisted catalogue in its display order. */ async () =>
      search
        .sortRailwaysByName(await repository.loadSearchableRailways(db))
        .map(line),
  search_catalogue:
    /** Compare ranked identities from the persisted catalogue. */ async (
      query,
    ) =>
      search
        .searchRailways(await repository.loadSearchableRailways(db), query)
        .map(/** Compare the identities in result order. */ ({ code }) => code),
  validate_database:
    /** Run the packaged database checks on the fixture bundle. */ () =>
      validateRailwayDatabase(databasePath, expectedSnapshot),
  validate_assets:
    /** Validate the fixture database with its selected geometry asset. */ (
      file,
    ) =>
      validateBundledRailwayAssets({
        databasePath,
        geojsonPath: file ? join(request.bundle, file) : geojsonPath,
        expectedSnapshot,
      }),
  railway_wire:
    /** Reduce railway schema validation to the fixture's acceptance flag. */ (
      value,
    ) => railwayWire(value),
  exchange_wire:
    /** Reduce exchange schema validation to the fixture's acceptance flag. */ (
      value,
    ) => exchange(value),
};

/** Preserve special numeric results in JSON for comparison with Python. */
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
      /** Encode results with the shared representations of non-JSON numbers. */ (
        _key,
        value,
      ) => encode(value),
    ),
  );
} finally {
  database.close();
}
