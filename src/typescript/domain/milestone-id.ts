import { isKilometricPosition } from "./kilometric-position.ts";
import type { RailwaySectionId } from "./railway-section-id.ts";

export class MilestoneId {
  readonly #sectionId: RailwaySectionId;
  readonly #positionMeters: number;

  /** Represent a recorded point by its owning section and exact PK. */
  public constructor(sectionId: RailwaySectionId, positionMeters: number) {
    if (!isKilometricPosition(positionMeters)) {
      throw new Error("Milestone position must be a non-negative metre value");
    }
    this.#sectionId = sectionId;
    this.#positionMeters = positionMeters;
  }

  /** Expose the section that disambiguates identical PKs on different sections. */
  public get sectionId(): RailwaySectionId {
    return this.#sectionId;
  }

  /** Expose the exact PK used for database ordering and lookup. */
  public get positionMeters(): number {
    return this.#positionMeters;
  }

  /** Expose the owning line for map and database consumers. */
  public get lineCode(): string {
    return this.#sectionId.lineCode;
  }

  /** Expose the one-based section rank within the line. */
  public get sectionRank(): number {
    return this.#sectionId.sectionRank;
  }

  /** Provide the portable key used in GeoJSON and exchange records. */
  public get value(): string {
    return `${this.#sectionId.value}:${this.#positionMeters}`;
  }
}
