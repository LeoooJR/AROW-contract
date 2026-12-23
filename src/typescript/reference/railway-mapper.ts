import { Railway } from "../domain/railway.ts";
import type {
  RailwaySectionGeometry,
  RailwaySectionInput,
} from "../domain/railway-section.ts";
import { isNonEmptyString, isRecord } from "../value-validation.ts";
import { decodeRailwaySectionDatabaseRow } from "./records.ts";
import { isMilestoneLabelForPosition } from "../domain/kilometric-position.ts";

interface DecodedSearchableRailwaySection {
  readonly lineCode: string;
  readonly lineName: string;
  readonly section: RailwaySectionInput;
}

interface RailwayAccumulator {
  readonly name: string;
  readonly sections: RailwaySectionInput[];
}

/** Translate SQL geometry metadata to the section model. */
function geometryFromDatabaseRow(
  row: ReturnType<typeof decodeRailwaySectionDatabaseRow>,
): RailwaySectionGeometry {
  if (row.has_geometry === 0) {
    return { status: "absent" };
  }

  return {
    gaiaId: row.idgaia,
    railwayType: row.type_ligne,
    status: "present",
  };
}

/** Require a catalogue row to contain consistent recorded PK limits. */
function decodeSearchableRailwaySection(
  value: unknown,
  index: number,
): DecodedSearchableRailwaySection {
  const context = `at row ${index}`;

  try {
    const row = decodeRailwaySectionDatabaseRow(value, context);
    const minimum = row.first_recorded_position_m;
    const maximum = row.last_recorded_position_m;
    if (
      !isRecord(value) ||
      minimum === null ||
      maximum === null ||
      (value.minimum_position_m !== undefined &&
        value.minimum_position_m !== minimum) ||
      (value.maximum_position_m !== undefined &&
        value.maximum_position_m !== maximum) ||
      !isNonEmptyString(value.minimum_label) ||
      !isNonEmptyString(value.maximum_label) ||
      !isMilestoneLabelForPosition(value.minimum_label, minimum) ||
      !isMilestoneLabelForPosition(value.maximum_label, maximum)
    ) {
      throw new Error("Invalid milestone range");
    }

    return {
      lineCode: row.code_ligne,
      lineName: row.lib_ligne,
      section: {
        geometry: geometryFromDatabaseRow(row),
        milestoneRange: {
          maximumLabel: value.maximum_label,
          maximumPositionMeters: maximum,
          minimumLabel: value.minimum_label,
          minimumPositionMeters: minimum,
        },
        sectionRank: row.rg_troncon,
      },
    };
  } catch (cause) {
    throw new Error(`Invalid searchable railway section ${context}`, { cause });
  }
}

/** Assemble the catalogue in first-seen line order and require consistent line names. */
export function searchableSectionRowsToRailways(
  rows: readonly unknown[],
): readonly Railway[] {
  const railways = new Map<string, RailwayAccumulator>();

  rows.forEach(addSection);
  return [...railways.entries()].map(
    /** Create each line from its accumulated sections in first-seen order. */ ([
      code,
      { name, sections },
    ]: [string, RailwayAccumulator]): Railway =>
      new Railway({ code, name, sections }),
  );

  /** Group sections by line while checking that they share its name. */
  function addSection(value: unknown, index: number): void {
    const row = decodeSearchableRailwaySection(value, index);
    const railway = railways.get(row.lineCode);
    if (railway !== undefined && railway.name !== row.lineName) {
      throw new Error(`Conflicting names for railway line ${row.lineCode}`);
    }

    const accumulator = railway ?? { name: row.lineName, sections: [] };
    accumulator.sections.push(row.section);
    railways.set(row.lineCode, accumulator);
  }
}
