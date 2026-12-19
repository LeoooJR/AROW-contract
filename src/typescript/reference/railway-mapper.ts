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
  } catch {
    throw new Error(`Invalid searchable railway section ${context}`);
  }
}

export function searchableSectionRowsToRailways(
  rows: readonly unknown[],
): readonly Railway[] {
  const railways = new Map<string, RailwayAccumulator>();

  rows.forEach((value, index) => {
    const row = decodeSearchableRailwaySection(value, index);
    const railway = railways.get(row.lineCode);
    if (railway !== undefined && railway.name !== row.lineName) {
      throw new Error(`Conflicting names for railway line ${row.lineCode}`);
    }

    const accumulator = railway ?? { name: row.lineName, sections: [] };
    accumulator.sections.push(row.section);
    railways.set(row.lineCode, accumulator);
  });

  return [...railways.entries()].map(
    ([code, { name, sections }]) => new Railway({ code, name, sections }),
  );
}
