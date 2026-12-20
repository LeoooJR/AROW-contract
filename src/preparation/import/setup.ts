import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

import { EXPECTED_RAILWAY_SNAPSHOT } from "../snapshot/configuration.ts";
import {
  DATABASE_DATA_REVISION,
  DATABASE_SCHEMA_VERSION,
} from "../../typescript/reference/database-version.ts";
import { parseMilestoneCsv } from "./csv.ts";
import { completeRailwaySections, createRailwayDatabase } from "./database.ts";
import { validateRailwayDatabase } from "../snapshot/database-validation.ts";
import { normalizeRailwayGeoJson } from "../../typescript/reference/geometry.ts";
import { validateImportedMilestones } from "./asset-consistency.ts";
import { createImportReport, validateImportReport } from "./import-report.ts";
import { downloadResource, RAILWAY_RESOURCES } from "./resources.ts";
import type {
  Milestone,
  RailwayResource,
  ParsedMilestones,
  SnapshotOptions,
  SkippedMilestone,
  SourcePaths,
  StagingWorkspace,
} from "./types.ts";
import type { GenerationSummary } from "../snapshot/types.ts";
import type {
  RailwayFeatureCollection,
  RailwaySection,
  RailwaySectionWithGeometry,
} from "../../typescript/reference/geometry-types.ts";

interface RailwaySources extends ParsedMilestones {
  readonly geojson: RailwayFeatureCollection;
  readonly geojsonSections: readonly RailwaySectionWithGeometry[];
}

/** Stage a verified local copy or download of each source before building the snapshot. */
async function prepareSources(
  staging: string,
  sourceDirectory?: string,
): Promise<SourcePaths> {
  const sources = Object.values(RAILWAY_RESOURCES);
  const downloads = await Promise.allSettled(
    sources.map(
      /** Stage this source in the importer workspace. */
      (resource: RailwayResource): Promise<void> =>
        prepareSource(resource, staging, sourceDirectory),
    ),
  );
  const failure = downloads.find(
    /** Report the first source failure after all preparations have settled. */ (
      result: PromiseSettledResult<void>,
    ): result is PromiseRejectedResult => result.status === "rejected",
  );
  if (failure !== undefined) throw failure.reason;
  return {
    rawGeojsonPath: join(staging, RAILWAY_RESOURCES.railwayGeojson.name),
    rawMilestonesPath: join(staging, RAILWAY_RESOURCES.milestones.name),
  };
}

/** Verify local mirror bytes or let the downloader verify a remote resource. */
async function prepareSource(
  resource: RailwayResource,
  staging: string,
  sourceDirectory: string | undefined,
): Promise<void> {
  const destination = join(staging, resource.name);
  if (sourceDirectory === undefined) {
    await downloadResource(resource, destination);
    return;
  }
  const input = join(sourceDirectory, resource.name);
  const stat = statSync(input);
  if (!stat.isFile() || stat.size > resource.maxBytes) {
    throw new Error(
      `${input} must be a file no larger than ${resource.maxBytes} bytes`,
    );
  }
  copyFileSync(input, destination);
  const hash = createHash("sha256")
    .update(readFileSync(destination))
    .digest("hex");
  if (hash !== resource.sha256) {
    throw new Error(
      `${input} checksum mismatch: expected ${resource.sha256}, received ${hash}`,
    );
  }
}

/** Decode both input formats into the records used by the importer. */
function readRailwaySources(workspace: SourcePaths): RailwaySources {
  const rawGeojson: unknown = JSON.parse(
    readFileSync(workspace.rawGeojsonPath, "utf8"),
  );
  const { geojson, sections: geojsonSections } =
    normalizeRailwayGeoJson(rawGeojson);
  const parsed = parseMilestoneCsv(readFileSync(workspace.rawMilestonesPath));
  return Object.freeze({ geojson, geojsonSections, ...parsed });
}

/** Account for output rows and source filtering in a common snapshot summary. */
function summarizeRailwayData(
  geojsonSections: readonly RailwaySectionWithGeometry[],
  sections: readonly RailwaySection[],
  milestones: readonly Milestone[],
  skippedCount: number,
  duplicateCount: number,
): GenerationSummary {
  const milestoneSectionIds = new Set(
    milestones.map(
      /** Index kept source points by section and exact PK for comparison with SQLite. */ (
        milestone: Milestone,
      ): string => `${milestone.code}:${milestone.rank}`,
    ),
  );
  return Object.freeze({
    duplicateMilestoneCount: duplicateCount,
    fallbackSectionCount: sections.length - geojsonSections.length,
    geometryCount: geojsonSections.length,
    geometryWithoutMilestoneCount: geojsonSections.filter(
      /** Identify drawable sections without a recorded point. */ (
        section: RailwaySectionWithGeometry,
      ): boolean => !milestoneSectionIds.has(`${section.code}:${section.rank}`),
    ).length,
    milestoneCount: milestones.length,
    railwaySectionCount: sections.length,
    skippedMilestoneCount: skippedCount,
  });
}

/** Build the SQLite, GeoJSON and audit files and validate their consistency before publication. */
export function buildStagedAssets(
  workspace: StagingWorkspace,
  expectedSnapshot: GenerationSummary | undefined,
): Readonly<{
  skipped: readonly SkippedMilestone[];
  summary: GenerationSummary;
}> {
  const sources = readRailwaySources(workspace);
  const { geojson, geojsonSections, milestones, skipped, duplicates } = sources;
  const sections = completeRailwaySections(geojsonSections, milestones);
  const summary = summarizeRailwayData(
    geojsonSections,
    sections,
    milestones,
    skipped.length,
    duplicates.length,
  );
  for (const [key, expected] of Object.entries(expectedSnapshot ?? {})) {
    const actual = summary[key as keyof GenerationSummary];
    if (actual !== expected) {
      throw new Error(
        `Generated ${key} does not match the pinned snapshot: expected ${expected}, received ${actual}`,
      );
    }
  }

  writeFileSync(workspace.stagedGeojsonPath, JSON.stringify(geojson));
  writeFileSync(
    workspace.stagedImportReportPath,
    `${JSON.stringify(createImportReport(workspace, sources, summary), null, 2)}\n`,
  );
  createRailwayDatabase(workspace.stagedDatabasePath, sections, milestones);
  validateRailwayDatabase(
    workspace.stagedDatabasePath,
    summary,
    geojsonSections,
  );
  validateImportedMilestones(workspace.stagedDatabasePath, milestones);
  validateImportReport(workspace.stagedImportReportPath, summary);
  return Object.freeze({ skipped, summary });
}

/** Publish a verified reference bundle in a new directory. */
export async function buildSnapshot({
  outputDirectory,
  sourceDirectory,
}: SnapshotOptions): Promise<GenerationSummary> {
  const target = resolve(outputDirectory);
  if (existsSync(target))
    throw new Error(`Output directory already exists: ${target}`);
  mkdirSync(dirname(target), { recursive: true });
  const staging = mkdtempSync(join(dirname(target), ".railway-reference-"));
  try {
    const sources = await prepareSources(staging, sourceDirectory);
    const bundle = join(staging, "bundle");
    mkdirSync(bundle);
    const database = "railway_reference.sqlite";
    const geometry = "lignes-par-type.geojson";
    const importReport = "railway_reference.import-report.json";
    const { summary } = buildStagedAssets(
      {
        ...sources,
        stagedDatabasePath: join(bundle, database),
        stagedGeojsonPath: join(bundle, geometry),
        stagedImportReportPath: join(bundle, importReport),
      },
      EXPECTED_RAILWAY_SNAPSHOT,
    );
    const sha256 = Object.fromEntries(
      [database, geometry, importReport].map(
        /** Record the exact bytes published for each bundle member. */ (
          name: string,
        ): [string, string] => [
          name,
          createHash("sha256")
            .update(readFileSync(join(bundle, name)))
            .digest("hex"),
        ],
      ),
    );
    writeFileSync(
      join(bundle, "manifest.json"),
      `${JSON.stringify(
        {
          formatVersion: 1,
          schemaVersion: DATABASE_SCHEMA_VERSION,
          dataRevision: DATABASE_DATA_REVISION,
          sha256,
        },
        null,
        2,
      )}\n`,
    );
    renameSync(bundle, target);
    return summary;
  } finally {
    rmSync(staging, { force: true, recursive: true });
  }
}
