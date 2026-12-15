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
  constructor(directory: string, failures: readonly unknown[]) {
    super(
      failures,
      `Could not restore all railway assets. Backups retained in ${directory}`,
    );
    this.name = "InstallationRecoveryError";
  }
}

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
  ].map((path) => basename(path).normalize("NFC").toLowerCase());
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

export function promoteStagedOutputs(workspace: InstallationWorkspace): void {
  const outputs = [
    [workspace.stagedImportReportPath, workspace.targetImportReportPath],
    [workspace.stagedGeojsonPath, workspace.targetGeojsonPath],
    [workspace.stagedDatabasePath, workspace.targetDatabasePath],
  ] as const;
  const lock = join(dirname(workspace.targetDatabasePath), INSTALL_LOCK);
  mkdirSync(lock);
  const undo: (() => void)[] = [];
  let recoveryRequired = false;
  try {
    for (const [index, [staged, target]] of outputs.entries()) {
      const current = lstatSync(target, { throwIfNoEntry: false });
      if (current !== undefined && !current.isFile()) {
        throw new Error(
          `Railway asset output must be a regular file: ${target}`,
        );
      }

      // Use the stable target filename so a retained backup identifies its destination.
      const backup = join(
        workspace.directory,
        `backup-${index}-${basename(target)}`,
      );
      if (current !== undefined) copyFileSync(target, backup);
      renameSync(staged, target);
      undo.push(
        current === undefined
          ? () => unlinkSync(target)
          : () => renameSync(backup, target),
      );
    }
  } catch (cause) {
    const failures: unknown[] = [];
    for (const restore of undo.reverse()) {
      try {
        restore();
      } catch (error) {
        failures.push(error);
      }
    }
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

export function removeStagingWorkspace(workspace: InstallationWorkspace): void {
  rmSync(workspace.directory, { force: true, recursive: true });
}
