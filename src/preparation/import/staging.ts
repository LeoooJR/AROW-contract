import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmdirSync,
  rmSync,
  unlinkSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

import type { InstallationWorkspace } from "./types.ts";

interface StagingOptions {
  readonly databasePath: string;
  readonly geojsonPath: string;
}

const INSTALL_LOCK = ".railway-database-install.lock";

export class InstallationRecoveryError extends AggregateError {
  /** Retain the backup location and the failures encountered during rollback. */
  constructor(directory: string, failures: readonly unknown[]) {
    super(
      failures,
      `Could not restore all railway assets. Backups retained in ${directory}`,
    );
    this.name = "InstallationRecoveryError";
  }
}

/** Reserve a private workspace for a set of distinct output files sharing a directory. */
export function createStagingWorkspace({
  databasePath,
  geojsonPath,
}: StagingOptions): InstallationWorkspace {
  const targetDatabasePath = resolve(databasePath);
  const targetGeojsonPath = resolve(geojsonPath);
  const outputDirectory = dirname(targetDatabasePath);
  if (outputDirectory !== dirname(targetGeojsonPath)) {
    throw new Error("Generated railway assets must share an output directory");
  }

  const targetImportReportPath = join(
    outputDirectory,
    "railway_reference.import-report.json",
  );
  const names = [
    targetDatabasePath,
    targetGeojsonPath,
    targetImportReportPath,
  ].map(
    /** Normalize paths conservatively to catch filename collisions. */ (
      path: string,
    ): string => basename(path).normalize("NFC").toLowerCase(),
  );
  if (new Set(names).size !== names.length || names.includes(INSTALL_LOCK)) {
    throw new Error("Generated railway assets require distinct output paths");
  }

  mkdirSync(outputDirectory, { recursive: true });
  const directory = mkdtempSync(join(outputDirectory, ".railway-database-"));
  return Object.freeze({
    directory,
    rawGeojsonPath: join(directory, "source.geojson"),
    rawMilestonesPath: join(directory, "source.csv"),
    stagedDatabasePath: join(directory, "railway_reference.generated"),
    stagedGeojsonPath: join(directory, "lignes-par-type.generated"),
    stagedImportReportPath: join(directory, "import-report.generated"),
    targetImportReportPath,
    targetDatabasePath,
    targetGeojsonPath,
  });
}

interface Promotion {
  readonly target: string;
  readonly backup?: string;
}

/** Publish all outputs under one lock and roll back earlier replacements on failure. */
export function promoteStagedOutputs(workspace: InstallationWorkspace): void {
  const outputs = [
    [workspace.stagedImportReportPath, workspace.targetImportReportPath],
    [workspace.stagedGeojsonPath, workspace.targetGeojsonPath],
    [workspace.stagedDatabasePath, workspace.targetDatabasePath],
  ] as const;
  const lock = join(dirname(workspace.targetDatabasePath), INSTALL_LOCK);
  mkdirSync(lock);
  const completed: Promotion[] = [];
  let recoveryRequired = false;
  try {
    for (const [index, [staged, target]] of outputs.entries()) {
      completed.push(promoteOutput(workspace.directory, staged, target, index));
    }
  } catch (cause) {
    const failures = restoreOutputs(completed);
    recoveryRequired = failures.length > 0;
    if (recoveryRequired) {
      throw new InstallationRecoveryError(workspace.directory, [
        cause,
        ...failures,
      ]);
    }
    throw cause;
  } finally {
    if (!recoveryRequired) rmdirSync(lock);
  }
}

/** Preserve the previous file before replacing its directory entry. */
function promoteOutput(
  directory: string,
  staged: string,
  target: string,
  index: number,
): Promotion {
  const current = lstatSync(target, { throwIfNoEntry: false });
  if (current !== undefined && !current.isFile()) {
    throw new Error(`Railway asset output must be a regular file: ${target}`);
  }
  const backup =
    current === undefined
      ? undefined
      : join(directory, `backup-${index}-${basename(target)}`);
  if (backup !== undefined) copyFileSync(target, backup);
  renameSync(staged, target);
  return { target, backup };
}

/** Undo completed replacements in reverse order and keep all restoration errors. */
function restoreOutputs(completed: readonly Promotion[]): readonly unknown[] {
  const failures: unknown[] = [];
  for (const { target, backup } of completed.toReversed()) {
    try {
      if (backup === undefined) unlinkSync(target);
      else renameSync(backup, target);
    } catch (error) {
      failures.push(error);
    }
  }
  return failures;
}

/** Clean up staged files after a successful publication or a complete rollback. */
export function removeStagingWorkspace(workspace: InstallationWorkspace): void {
  rmSync(workspace.directory, { force: true, recursive: true });
}
