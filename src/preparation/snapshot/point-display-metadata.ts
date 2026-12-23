import type { DatabaseSync } from "node:sqlite";

export const FIND_INVALID_POINT_VISIBILITY = `
    SELECT code_ligne, rg_troncon, position_m FROM kilometric_points
    WHERE visibility_class != CASE
      WHEN position_m % 1000 = 0 THEN 0
      WHEN position_m % 500 = 0 THEN 1
      WHEN position_m % 100 = 0 THEN 2
      ELSE 3 END
    LIMIT 1
  `;
export const POINT_DISPLAY_INDEX_COLUMNS = [
  "visibility_class",
  "longitude",
  "latitude",
  "code_ligne",
  "rg_troncon",
  "position_m",
] as const;
export const POINT_DISPLAY_INDEX_INFO =
  "PRAGMA index_xinfo(kilometric_points_display_idx)";
export const POINT_DISPLAY_INDEX_LIST = "PRAGMA index_list(kilometric_points)";

/** Verify visibility classes and the index used by viewport queries. */
export function validatePointDisplayMetadata(database: DatabaseSync): void {
  const invalid = database.prepare(FIND_INVALID_POINT_VISIBILITY).get();
  if (invalid !== undefined)
    throw new Error(
      "Generated database contains an invalid point visibility class",
    );

  const columns = database.prepare(POINT_DISPLAY_INDEX_INFO).all();
  const index = database
    .prepare(POINT_DISPLAY_INDEX_LIST)
    .all()
    .find(
      /** Find the schema descriptor or result required for validation. */ (
        row: Record<string, import("node:sqlite").SQLOutputValue>,
      ): boolean => row.name === "kilometric_points_display_idx",
    );
  if (
    index === undefined ||
    index.unique !== 0 ||
    index.partial !== 0 ||
    columns.length !== POINT_DISPLAY_INDEX_COLUMNS.length ||
    columns.some(
      /** Verify the order, collation and key flags of the point display index. */ (
        row: Record<string, import("node:sqlite").SQLOutputValue>,
        i: number,
      ): boolean =>
        row.name !== POINT_DISPLAY_INDEX_COLUMNS[i] ||
        row.desc !== 0 ||
        row.coll !== "BINARY" ||
        row.key !== (i < 3 ? 1 : 0),
    )
  )
    throw new Error(
      "Generated database has a missing or invalid point display index",
    );
}
