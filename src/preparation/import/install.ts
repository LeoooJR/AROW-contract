import {
  DEFAULT_RAILWAY_DATABASE_PATH,
  DEFAULT_RAILWAY_GEOJSON_PATH,
  EXPECTED_RAILWAY_SNAPSHOT,
} from "../snapshot/configuration.ts";
import { duplicateFilterWarning } from "./import-report.ts";
import { downloadResource, RAILWAY_RESOURCES } from "./resources.ts";
import { buildStagedAssets } from "./setup.ts";
import {
  createStagingWorkspace,
  InstallationRecoveryError,
  promoteStagedOutputs,
  removeStagingWorkspace,
} from "./staging.ts";
import type {
  GenerationLogger,
  RailwayResources,
  SetupOptions,
  StagingWorkspace,
} from "./types.ts";
import type { GenerationSummary } from "../snapshot/types.ts";

/** Stage all source files and let their downloads settle before handling a failure. */
async function downloadRailwaySources(
  workspace: StagingWorkspace,
  resources: RailwayResources,
  fetchImplementation: NonNullable<SetupOptions["fetchImplementation"]>,
): Promise<void> {
  const results = await Promise.allSettled([
    downloadResource(
      resources.railwayGeojson,
      workspace.rawGeojsonPath,
      fetchImplementation,
    ),
    downloadResource(
      resources.milestones,
      workspace.rawMilestonesPath,
      fetchImplementation,
    ),
  ]);
  const failure = results.find(
    /** Choose the first failed download after all destinations have settled. */ (
      result: PromiseSettledResult<void>,
    ): result is PromiseRejectedResult => result.status === "rejected",
  );
  if (failure !== undefined) {
    throw failure.reason;
  }
}

/** Summarize the published output and point users to the filtering audit. */
function reportGeneration(
  { skipped, summary }: ReturnType<typeof buildStagedAssets>,
  logger: GenerationLogger,
  reportPath: string,
): void {
  logger.warn(
    duplicateFilterWarning(summary.duplicateMilestoneCount, reportPath),
  );
  for (const skippedMilestone of skipped) {
    logger.warn(
      `Skipped unsupported milestone ${skippedMilestone.label} at CSV line ${skippedMilestone.lineNumber}`,
    );
  }
  logger.log(
    `Prepared ${summary.railwaySectionCount} railway sections and ${summary.milestoneCount} milestones`,
  );
}

/** Prepare and publish the local assets with rollback on installation failure. */
export async function setupRailwayDatabase({
  databasePath = DEFAULT_RAILWAY_DATABASE_PATH,
  expectedSnapshot = EXPECTED_RAILWAY_SNAPSHOT,
  fetchImplementation = fetch,
  geojsonPath = DEFAULT_RAILWAY_GEOJSON_PATH,
  logger = console,
  resources = RAILWAY_RESOURCES,
}: SetupOptions = {}): Promise<GenerationSummary> {
  const workspace = createStagingWorkspace({
    databasePath,
    geojsonPath,
  });
  let retainBackups = false;
  try {
    await downloadRailwaySources(workspace, resources, fetchImplementation);
    const result = buildStagedAssets(workspace, expectedSnapshot);
    promoteStagedOutputs(workspace);
    reportGeneration(result, logger, workspace.targetImportReportPath);
    return result.summary;
  } catch (error) {
    retainBackups = error instanceof InstallationRecoveryError;
    throw error;
  } finally {
    if (!retainBackups) removeStagingWorkspace(workspace);
  }
}
