import {
  isRailwaySectionRank,
  RailwaySectionId,
} from "../domain/railway-section-id.ts";
import { MilestoneId } from "../domain/milestone-id.ts";
import { Milestone } from "../domain/milestone.ts";
import { Railway } from "../domain/railway.ts";
import type { RailwaySection } from "../domain/railway-section.ts";
import { isCanonicalRailwayLineCode } from "../domain/line-code.ts";
import { isMilestoneLabelForPosition } from "../domain/kilometric-position.ts";
import { isNonEmptyString, isRecord } from "../value-validation.ts";
import { geographicCoordinatesFromPosition } from "../geography/geojson-position.ts";
import type { RailwayProperties } from "./geometry-types.ts";

type MilestoneGeoJSONProperties = Readonly<
  ReturnType<Milestone["toGeoJSON"]>["properties"]
>;

interface RailwayMapFeature {
  readonly geometry: {
    readonly type: string;
    readonly coordinates?: unknown;
  } | null;
  readonly properties: unknown;
  readonly id?: string | number | undefined;
}

/** Check the identity and label fields needed to recover a rendered point. */
function isMilestoneProperties(
  properties: unknown,
): properties is MilestoneGeoJSONProperties {
  return (
    isRecord(properties) &&
    isCanonicalRailwayLineCode(properties.lineCode) &&
    isRailwaySectionRank(properties.sectionRank) &&
    isMilestoneLabelForPosition(properties.label, properties.positionMeters)
  );
}

/** Recover the exact milestone identity and position from a rendered map point. */
export function milestoneFromFeature(
  feature: RailwayMapFeature,
): Milestone | undefined {
  if (
    feature.geometry?.type !== "Point" ||
    !isMilestoneProperties(feature.properties)
  ) {
    return undefined;
  }

  const coordinates = geographicCoordinatesFromPosition(
    feature.geometry.coordinates,
  );
  if (coordinates === undefined) {
    return undefined;
  }

  const milestone = new Milestone({
    id: new MilestoneId(
      new RailwaySectionId(
        feature.properties.lineCode,
        feature.properties.sectionRank,
      ),
      feature.properties.positionMeters,
    ),
    coordinates,
    label: feature.properties.label,
  });

  return feature.id === milestone.id.value ? milestone : undefined;
}

/** Check the fields needed to recover the section and its geometry metadata. */
function isRailwayProperties(
  properties: unknown,
): properties is RailwayProperties {
  return (
    isRecord(properties) &&
    isCanonicalRailwayLineCode(properties.code_ligne) &&
    isRailwaySectionRank(properties.rg_troncon) &&
    isNonEmptyString(properties.idgaia) &&
    isNonEmptyString(properties.lib_ligne) &&
    isNonEmptyString(properties.type_ligne)
  );
}

/** Recover the selected railway section from its rendered line feature. */
export function railwayFromFeature(
  feature: RailwayMapFeature,
): RailwaySection | undefined {
  if (
    feature.geometry?.type !== "LineString" &&
    feature.geometry?.type !== "MultiLineString"
  ) {
    return undefined;
  }

  if (!isRailwayProperties(feature.properties)) {
    return undefined;
  }

  const railway = new Railway({
    code: feature.properties.code_ligne,
    name: feature.properties.lib_ligne,
    sections: [
      {
        geometry: {
          gaiaId: feature.properties.idgaia,
          railwayType: feature.properties.type_ligne,
          status: "present",
        },
        sectionRank: feature.properties.rg_troncon,
      },
    ],
  });
  const section = railway.sections[0];

  return section !== undefined && feature.id === section.id.value
    ? section
    : undefined;
}
