import { AbstractRailwayNetworkFeature } from "./abstract-railway-network-feature.ts";
import type { Railway } from "./railway.ts";
import type { RailwayMilestoneRange } from "./railway-milestone-range.ts";
import { isNonEmptyString, isUnsignedInteger } from "../value-validation.ts";
import { isMilestoneLabelForPosition } from "./kilometric-position.ts";
import { RailwaySectionId } from "./railway-section-id.ts";

/** Geometry availability and infrastructure metadata, independent of recorded points. */
export type RailwaySectionGeometry =
  | {
      readonly gaiaId: string;
      readonly railwayType: string;
      readonly status: "present";
    }
  | { readonly status: "absent" };

export interface RailwaySectionInput {
  readonly geometry: RailwaySectionGeometry;
  readonly milestoneRange?: RailwayMilestoneRange;
  readonly sectionRank: number;
}

/** Require consistent geometry availability and metadata when constructing a section. */
function validateGeometry(
  geometry: RailwaySectionGeometry,
): RailwaySectionGeometry {
  if (geometry.status === "absent") {
    if ("gaiaId" in geometry || "railwayType" in geometry) {
      throw new Error(
        "Railway section without geometry must not contain geometry metadata",
      );
    }
    return Object.freeze({ status: "absent" });
  }

  if (
    !isNonEmptyString(geometry.gaiaId) ||
    !isNonEmptyString(geometry.railwayType)
  ) {
    throw new Error("Railway section geometry metadata must be complete");
  }
  return Object.freeze({ ...geometry });
}

/** Ensure section endpoint labels and positions agree before exposing PK limits. */
function validateMilestoneRange(
  range: RailwayMilestoneRange | undefined,
): RailwayMilestoneRange | undefined {
  if (range === undefined) {
    return undefined;
  }
  if (
    !isNonEmptyString(range.minimumLabel) ||
    !isNonEmptyString(range.maximumLabel) ||
    !isUnsignedInteger(range.minimumPositionMeters) ||
    !isUnsignedInteger(range.maximumPositionMeters) ||
    !isMilestoneLabelForPosition(
      range.minimumLabel,
      range.minimumPositionMeters,
    ) ||
    !isMilestoneLabelForPosition(
      range.maximumLabel,
      range.maximumPositionMeters,
    ) ||
    range.minimumPositionMeters > range.maximumPositionMeters
  ) {
    throw new Error("Railway section milestone range is invalid");
  }
  return Object.freeze({ ...range });
}

export class RailwaySection extends AbstractRailwayNetworkFeature<
  "railway-section",
  RailwaySectionId
> {
  public readonly kind = "railway-section";

  readonly #geometry: RailwaySectionGeometry;
  readonly #milestoneRange: RailwayMilestoneRange | undefined;
  readonly #railway: Railway;

  /** Create a line section with its stable identity and validated metadata. */
  public constructor(railway: Railway, input: RailwaySectionInput) {
    super(new RailwaySectionId(railway.code, input.sectionRank));
    this.#railway = railway;
    this.#geometry = validateGeometry(input.geometry);
    this.#milestoneRange = validateMilestoneRange(input.milestoneRange);
  }

  /** Describe whether the track is available for display and supply its identifying metadata. */
  public get geometry(): RailwaySectionGeometry {
    return this.#geometry;
  }

  /** Expose the recorded PK limits when the section has milestones. */
  public get milestoneRange(): RailwayMilestoneRange | undefined {
    return this.#milestoneRange;
  }

  /** Expose the line name used in the catalogue and displayed on the map. */
  public get name(): string {
    return this.#railway.name;
  }

  /** Expose the parent line that owns this section and its display name. */
  public get railway(): Railway {
    return this.#railway;
  }
}
