import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { styleText } from "node:util";

import { isRecord } from "../../typescript/value-validation.ts";
import { parseMilestoneLabel } from "../../typescript/domain/kilometric-position.ts";
import type { GenerationSummary } from "../snapshot/types.ts";
import type {
  MilestoneSourceRow,
  ParsedMilestones,
  StagingWorkspace,
} from "./types.ts";

export const DUPLICATE_POLICY = "FIRST_CSV_OCCURRENCE_WINS";
export const SUPPORTED_PK_RULE =
  "digits+three-digits; non-negative safe integer metres";

interface ImportReport {
  readonly formatVersion: number;
  readonly duplicatePolicy: string;
  readonly supportedPkRule: string;
  readonly sources: Readonly<{
    csvSha256: string;
    railwayGeojsonSha256: string;
  }>;
  readonly summary: GenerationSummary;
  readonly unsupported: ParsedMilestones["skipped"];
  readonly duplicates: ParsedMilestones["duplicates"];
}

/** Record the checked inputs, generated counts and CSV filtering decisions. */
export function createImportReport(
  workspace: StagingWorkspace,
  parsed: ParsedMilestones,
  summary: GenerationSummary,
): ImportReport {
  const checksum =
    /** Identify the exact source bytes recorded in the import audit. */ (
      path: string,
    ): string => createHash("sha256").update(readFileSync(path)).digest("hex");
  return {
    formatVersion: 1,
    duplicatePolicy: DUPLICATE_POLICY,
    supportedPkRule: SUPPORTED_PK_RULE,
    sources: {
      csvSha256: checksum(workspace.rawMilestonesPath),
      railwayGeojsonSha256: checksum(workspace.rawGeojsonPath),
    },
    summary,
    unsupported: parsed.skipped,
    duplicates: parsed.duplicates,
  };
}

/** Reject a locally generated audit whose entries disagree with the snapshot or import policy. */
export function validateImportReport(
  path: string,
  summary: GenerationSummary,
): void {
  const report: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (
    !isRecord(report) ||
    report.formatVersion !== 1 ||
    report.duplicatePolicy !== DUPLICATE_POLICY ||
    report.supportedPkRule !== SUPPORTED_PK_RULE ||
    !isRecord(report.summary) ||
    !isRecord(report.sources) ||
    !Array.isArray(report.unsupported) ||
    !Array.isArray(report.duplicates)
  ) {
    throw new Error("Import report has an invalid format or filtering policy");
  }
  for (const hash of [
    report.sources.csvSha256,
    report.sources.railwayGeojsonSha256,
  ]) {
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))
      throw new Error("Import report has invalid source hashes");
  }
  for (const key of Object.keys(summary) as (keyof GenerationSummary)[]) {
    if (report.summary[key] !== summary[key])
      throw new Error(`Import report ${key} does not match the snapshot`);
  }
  if (
    report.unsupported.length !== summary.skippedMilestoneCount ||
    report.duplicates.length !== summary.duplicateMilestoneCount
  ) {
    throw new Error("Import report filtering counts do not match its entries");
  }
  validateUnsupportedEntries(report.unsupported);
  validateDuplicateEntries(report.duplicates);
}

/** Require enough source context to diagnose each skipped PK. */
function validateUnsupportedEntries(entries: readonly unknown[]): void {
  for (const entry of entries) {
    if (
      !isRecord(entry) ||
      typeof entry.lineNumber !== "number" ||
      !Number.isSafeInteger(entry.lineNumber) ||
      entry.lineNumber < 2 ||
      typeof entry.label !== "string" ||
      entry.reason !== "unsupported-pk"
    ) {
      throw new Error("Import report has an invalid unsupported-PK entry");
    }
  }
}

/** Check the identity, order and source fields of every discarded duplicate. */
function validateDuplicateEntries(entries: readonly unknown[]): void {
  for (const entry of entries) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== "string" ||
      !/^\d{6}:[1-9]\d*:\d+$/.test(entry.id) ||
      !isSourceRow(entry.kept) ||
      !isSourceRow(entry.discarded) ||
      entry.kept.lineNumber >= entry.discarded.lineNumber
    ) {
      throw new Error(
        "Import report has an invalid first-occurrence audit entry",
      );
    }
    const position = Number(entry.id.split(":")[2]);
    if (
      !Number.isSafeInteger(position) ||
      [entry.kept, entry.discarded].some(
        /** Check that both occurrences use a label consistent with the duplicate identity. */ (
          row: MilestoneSourceRow,
        ): boolean =>
          parseMilestoneLabel(row.label)?.positionMeters !== position,
      )
    ) {
      throw new Error(
        "Import report duplicate identity disagrees with its labels",
      );
    }
  }
}

/** Check that a report preserves the source values needed to audit a discarded point. */
function isSourceRow(value: unknown): value is MilestoneSourceRow {
  return (
    isRecord(value) &&
    typeof value.lineNumber === "number" &&
    Number.isSafeInteger(value.lineNumber) &&
    value.lineNumber >= 2 &&
    typeof value.label === "string" &&
    typeof value.type === "string" &&
    typeof value.latitude === "string" &&
    typeof value.longitude === "string"
  );
}

/** Summarize duplicate filtering in the generation log and point readers to the audit. */
export function duplicateFilterWarning(
  count: number,
  reportPath: string,
  {
    colors = process.env.NO_COLOR === undefined &&
      Boolean(process.stderr.isTTY),
  }: Readonly<{ colors?: boolean }> = {},
): string {
  const message = `WARNING: DUPLICATE FILTER APPLIED — FIRST CSV OCCURRENCE WINS. Discarded ${count} duplicate rows. Audit: ${reportPath}`;
  return colors && process.env.NO_COLOR === undefined
    ? styleText(["red", "bold"], message, { validateStream: false })
    : message;
}
