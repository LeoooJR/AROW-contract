import { RailwaySectionId } from "../../typescript/domain/railway-section-id.ts";
import { parseMilestoneLabel } from "../../typescript/domain/kilometric-position.ts";
import { canonicalRailwayLineCode } from "../../typescript/domain/line-code.ts";
import {
  requireCoordinate,
  requirePositiveInteger,
} from "../../typescript/reference/geometry-validation.ts";
import { MilestoneId } from "../../typescript/domain/milestone-id.ts";
import type {
  DuplicateMilestone,
  Milestone,
  MilestoneSourceRow,
  ParsedMilestones,
  SkippedMilestone,
} from "./types.ts";

const EXPECTED_HEADER = Object.freeze([
  "TYPE_REPER",
  "PK",
  "LIGNE",
  "CODE_LIGNE",
  "RG_TRONCON",
  "latitude",
  "longitude",
]);
const LINE_REFERENCE = /^(\d{6})-(\d+)$/;

interface MilestoneImportRows {
  readonly milestones: Milestone[];
  readonly skipped: SkippedMilestone[];
  readonly sources: Map<string, MilestoneSourceRow>;
  readonly duplicates: DuplicateMilestone[];
}

/** Read source points and preserve an audit of unsupported PKs and discarded duplicates. */
export function parseMilestoneCsv(buffer: Uint8Array): ParsedMilestones {
  const [header, ...lines] = Buffer.from(buffer)
    .toString("latin1")
    .split(/\r?\n/);
  if (header !== EXPECTED_HEADER.join(";")) {
    throw new Error("Milestone CSV header does not match the expected format");
  }

  const rows: MilestoneImportRows = {
    milestones: [],
    skipped: [],
    sources: new Map(),
    duplicates: [],
  };
  for (const [index, line] of lines.entries()) {
    if (line !== "") recordMilestoneRow(rows, line, index + 2);
  }

  return Object.freeze({
    milestones: Object.freeze(rows.milestones.sort(compareMilestones)),
    skipped: Object.freeze(rows.skipped),
    duplicates: Object.freeze(rows.duplicates),
  });
}

/** Classify a CSV row before decoding the coordinates of a retained point. */
function recordMilestoneRow(
  rows: MilestoneImportRows,
  line: string,
  lineNumber: number,
): void {
  const fields = line.split(";");
  if (fields.length !== EXPECTED_HEADER.length) {
    throw new Error(
      `Milestone CSV line ${lineNumber} must contain ${EXPECTED_HEADER.length} columns`,
    );
  }
  const [type, label, , , , latitude, longitude] = fields;
  const positionMeters = parseMilestoneLabel(label)?.positionMeters;
  if (positionMeters === undefined) {
    rows.skipped.push(
      Object.freeze({ label, lineNumber, reason: "unsupported-pk" }),
    );
    return;
  }

  const milestone = parseMilestoneIdentity(fields, lineNumber, positionMeters);
  const section = new RailwaySectionId(milestone.code, milestone.rank);
  const id = new MilestoneId(section, positionMeters).value;
  const source = Object.freeze({
    lineNumber,
    label,
    type,
    latitude,
    longitude,
  });
  const kept = rows.sources.get(id);
  // Retain the first CSV occurrence and audit later coordinates as supplied.
  if (kept !== undefined) {
    rows.duplicates.push(Object.freeze({ id, kept, discarded: source }));
    return;
  }
  rows.milestones.push(readMilestoneCoordinates(milestone, source));
  rows.sources.set(id, source);
}

/** Require the source line and rank fields to agree before accepting a point. */
function parseMilestoneIdentity(
  fields: readonly string[],
  lineNumber: number,
  positionMeters: number,
): Pick<Milestone, "code" | "rank" | "label" | "positionMeters"> {
  const context = `Milestone CSV line ${lineNumber}`;
  const [, label, lineReferenceValue, codeValue, rankValue] = fields;
  if (!/^\d{1,6}$/.test(codeValue)) {
    throw new Error(`${context} CODE_LIGNE must contain one to six digits`);
  }

  const code = canonicalRailwayLineCode(Number(codeValue));
  const lineReference = parseLineReference(
    lineReferenceValue,
    `${context} LIGNE`,
  );
  if (lineReference.code !== code) {
    throw new Error(
      `${context} LIGNE and CODE_LIGNE must identify the same line`,
    );
  }

  const rank =
    rankValue === ""
      ? lineReference.rank
      : requirePositiveInteger(Number(rankValue), `${context} RG_TRONCON`);
  if (rank !== lineReference.rank) {
    throw new Error(
      `${context} LIGNE and RG_TRONCON must identify the same rank`,
    );
  }

  return Object.freeze({
    code,
    label,
    positionMeters,
    rank,
  });
}

/** Separate the padded line code and one-based rank from the source section reference. */
function parseLineReference(
  value: string,
  context: string,
): Readonly<{ code: string; rank: number }> {
  const match = LINE_REFERENCE.exec(value);
  if (match === null) {
    throw new Error(`${context} must use the six-digit-code-rank format`);
  }
  return {
    code: match[1],
    rank: requirePositiveInteger(Number(match[2]), `${context} rank`),
  };
}

/** Validate the geographic fields of the CSV occurrence kept for a point. */
function readMilestoneCoordinates(
  identity: Pick<Milestone, "code" | "rank" | "label" | "positionMeters">,
  source: MilestoneSourceRow,
): Milestone {
  const context = `Milestone CSV line ${source.lineNumber}`;
  return Object.freeze({
    ...identity,
    latitude: requireCoordinate(
      parseDecimal(source.latitude, `${context} latitude`),
      -90,
      90,
      `${context} latitude`,
    ),
    longitude: requireCoordinate(
      parseDecimal(source.longitude, `${context} longitude`),
      -180,
      180,
      `${context} longitude`,
    ),
  });
}

/** Decode a source coordinate in the decimal formats found in milestone CSV rows. */
function parseDecimal(value: string, context: string): number {
  if (!/^-?\d+(?:[.,]\d+)?(?:e[+-]?\d+)?$/i.test(value)) {
    throw new Error(`${context} must be a decimal number`);
  }
  return Number(value.replace(",", "."));
}

/** Establish the section and PK order required by SQLite population. */
function compareMilestones(left: Milestone, right: Milestone): number {
  return (
    left.code.localeCompare(right.code) ||
    left.rank - right.rank ||
    left.positionMeters - right.positionMeters
  );
}
