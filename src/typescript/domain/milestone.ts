import { AbstractRailwayNetworkFeature } from "./abstract-railway-network-feature.ts";
import {
  createGeographicCoordinates,
  type GeographicCoordinates,
} from "../geographic-coordinates.ts";
import {
  isMilestoneLabelForPosition,
  METRES_PER_KILOMETRE,
} from "./kilometric-position.ts";
import type { MilestoneId } from "./milestone-id.ts";

export interface MilestoneInput {
  readonly coordinates: GeographicCoordinates;
  readonly label: string;
  readonly id: MilestoneId;
}

interface MilestoneFeature {
  type: "Feature";
  id: string;
  geometry: { type: "Point"; coordinates: number[] };
  properties: {
    label: string;
    lineCode: string;
    sectionRank: number;
    positionMeters: number;
  };
}

export class Milestone extends AbstractRailwayNetworkFeature<
  "milestone",
  MilestoneId
> {
  public readonly kind = "milestone";

  readonly #coordinates: GeographicCoordinates;
  readonly #label: string;

  /** Require the supplied identity, label and coordinates to describe a valid point. */
  public constructor(input: MilestoneInput) {
    super(input.id);
    if (input.label.length === 0) {
      throw new Error("Milestone label must not be empty");
    }
    if (!isMilestoneLabelForPosition(input.label, input.id.positionMeters)) {
      throw new Error("Milestone label and position must agree");
    }

    this.#coordinates = createGeographicCoordinates(
      input.coordinates,
      "Milestone coordinates",
    );
    this.#label = input.label;
  }

  /** Expose the validated position used to draw or apply this milestone. */
  public get coordinates(): GeographicCoordinates {
    return this.#coordinates;
  }

  /** Provide the whole kilometre component shown in PK inputs. */
  public get kilometer(): number {
    return Math.floor(this.id.positionMeters / METRES_PER_KILOMETRE);
  }

  /** Preserve the source PK label for display. */
  public get label(): string {
    return this.#label;
  }

  /** Expose the exact PK used for database ordering and lookup. */
  public get positionMeters(): number {
    return this.id.positionMeters;
  }

  /** Serialize the point with the identity metadata needed to decode a map selection. */
  public toGeoJSON(): MilestoneFeature {
    return {
      type: "Feature" as const,
      id: this.id.value,
      geometry: {
        type: "Point" as const,
        coordinates: [this.coordinates.longitude, this.coordinates.latitude],
      },
      properties: {
        label: this.label,
        lineCode: this.lineCode,
        sectionRank: this.sectionRank,
        positionMeters: this.positionMeters,
      },
    };
  }
}
