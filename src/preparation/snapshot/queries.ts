import { DATABASE_SCHEMA_VERSION } from "../../typescript/reference/database-version.ts";
export { DATABASE_SCHEMA_VERSION };

export const CHECK_SCHEMA_VERSION = "PRAGMA user_version";
export const CHECK_DATABASE_INTEGRITY = "PRAGMA integrity_check";
export const CHECK_FOREIGN_KEYS = "PRAGMA foreign_key_check";
export const FIND_CONFLICTING_LINE_NAMES = `
  SELECT code_ligne FROM railway_sections
  WHERE milestone_count > 0
  GROUP BY code_ligne HAVING COUNT(DISTINCT lib_ligne) > 1
  LIMIT 1
`;

export const FIND_INVALID_SECTION_COUNT = `
  SELECT section.code_ligne, section.rg_troncon
  FROM railway_sections AS section
  LEFT JOIN (
    SELECT code_ligne, rg_troncon, COUNT(*) AS actual_count
    FROM kilometric_points GROUP BY code_ligne, rg_troncon
  ) AS recorded USING (code_ligne, rg_troncon)
  WHERE section.milestone_count != COALESCE(recorded.actual_count, 0)
  LIMIT 1
`;

export const FIND_INVALID_MILESTONE_ORDINAL = `
  WITH ordered AS (
    SELECT position_in_section,
      ROW_NUMBER() OVER (
        PARTITION BY code_ligne, rg_troncon ORDER BY position_m
      ) AS expected_position
    FROM kilometric_points
  )
  SELECT position_in_section FROM ordered
  WHERE position_in_section != expected_position LIMIT 1
`;

export const SELECT_DATABASE_COUNTS = `
  SELECT
    (SELECT COUNT(*) FROM railway_sections) AS railway_section_count,
    (SELECT COUNT(*) FROM railway_sections WHERE has_geometry = 1) AS geometry_count,
    (SELECT COUNT(*) FROM railway_sections WHERE has_geometry = 0) AS fallback_section_count,
    (SELECT COUNT(*)
       FROM railway_sections AS railway
      WHERE railway.has_geometry = 1
        AND NOT EXISTS (
          SELECT 1
            FROM kilometric_points AS point
           WHERE point.code_ligne = railway.code_ligne
             AND point.rg_troncon = railway.rg_troncon
        )) AS geometry_without_milestone_count,
    (SELECT COUNT(*) FROM kilometric_points) AS milestone_count
`;

export const SELECT_GEOMETRIC_SECTIONS = `
  SELECT code_ligne, rg_troncon, idgaia, lib_ligne, type_ligne
  FROM railway_sections
  WHERE has_geometry = 1
`;
