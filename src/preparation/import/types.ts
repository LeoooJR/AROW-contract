import type { GenerationSummary } from "../snapshot/types.ts";

/** Supply the fetch boundary used to obtain pinned source files. */
export type FetchImplementation = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface GenerationLogger {
  /** Send a normal generation event to the caller’s logging destination. */
  log(message: string): void;
  /** Highlight generation information that requires the caller’s attention. */
  warn(message: string): void;
}

interface RailwayResourceMetadata {
  readonly maxBytes: number;
  readonly name: string;
  readonly sha256: string;
  readonly timeoutMs: number;
}

type RailwayResourceLocation =
  | { readonly fileId: string; readonly url?: never }
  | { readonly fileId?: never; readonly url: string };

export type RailwayResource = Readonly<
  RailwayResourceMetadata & RailwayResourceLocation
>;

export interface RailwayResources {
  readonly railwayGeojson: RailwayResource;
  readonly milestones: RailwayResource;
}

export interface Milestone {
  readonly code: string;
  readonly label: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly positionMeters: number;
  readonly rank: number;
}

export interface SkippedMilestone {
  readonly label: string;
  readonly lineNumber: number;
  readonly reason: "unsupported-pk";
}

export interface MilestoneSourceRow {
  readonly lineNumber: number;
  readonly label: string;
  readonly type: string;
  readonly latitude: string;
  readonly longitude: string;
}

export interface DuplicateMilestone {
  readonly id: string;
  readonly kept: MilestoneSourceRow;
  readonly discarded: MilestoneSourceRow;
}

export interface ParsedMilestones {
  readonly milestones: readonly Milestone[];
  readonly skipped: readonly SkippedMilestone[];
  readonly duplicates: readonly DuplicateMilestone[];
}

export interface SourcePaths {
  readonly rawGeojsonPath: string;
  readonly rawMilestonesPath: string;
}

export type SnapshotOptions = Readonly<{
  outputDirectory: string;
  sourceDirectory?: string;
}>;

export interface StagingWorkspace extends SourcePaths {
  readonly stagedDatabasePath: string;
  readonly stagedGeojsonPath: string;
  readonly stagedImportReportPath: string;
}

export interface InstallationWorkspace extends StagingWorkspace {
  readonly directory: string;
  readonly targetDatabasePath: string;
  readonly targetGeojsonPath: string;
  readonly targetImportReportPath: string;
}

export interface SetupOptions {
  readonly databasePath?: string;
  readonly expectedSnapshot?: GenerationSummary | undefined;
  readonly fetchImplementation?: FetchImplementation;
  readonly geojsonPath?: string;
  readonly logger?: GenerationLogger;
  readonly resources?: RailwayResources;
}
