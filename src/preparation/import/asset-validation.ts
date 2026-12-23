import { dirname, join } from "node:path";
import {
  DEFAULT_RAILWAY_DATABASE_PATH,
  EXPECTED_RAILWAY_SNAPSHOT,
} from "../snapshot/configuration.ts";
import {
  validateBundledRailwayAssets,
  validationFailure,
  type RailwayAssetValidationOptions,
} from "../snapshot/asset-validation.ts";
import { validateImportReport } from "./import-report.ts";

/** Check whether a locally prepared database and its import audit agree with the snapshot. */
export function validateRailwayAssets(
  options: RailwayAssetValidationOptions = {},
): void {
  validateBundledRailwayAssets(options);
  const databasePath = options.databasePath ?? DEFAULT_RAILWAY_DATABASE_PATH;
  const expectedSnapshot =
    options.expectedSnapshot ?? EXPECTED_RAILWAY_SNAPSHOT;
  try {
    validateImportReport(
      join(dirname(databasePath), "railway_reference.import-report.json"),
      expectedSnapshot,
    );
  } catch (cause) {
    throw validationFailure("Railway import report", cause);
  }
}
