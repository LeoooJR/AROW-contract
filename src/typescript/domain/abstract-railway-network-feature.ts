import type { RailwaySectionId } from "./railway-section-id.ts";
import type { MilestoneId } from "./milestone-id.ts";

export abstract class AbstractRailwayNetworkFeature<
  TKind extends string,
  TId extends RailwaySectionId | MilestoneId,
> {
  public abstract readonly kind: TKind;

  readonly #id: TId;

  /** Bind a railway feature to its stable section or milestone identity. */
  protected constructor(id: TId) {
    this.#id = id;
  }

  /** Expose the portable identity carried by the feature. */
  public get id(): TId {
    return this.#id;
  }

  /** Expose the owning line for map and database consumers. */
  public get lineCode(): string {
    return this.#id.lineCode;
  }

  /** Expose the one-based section rank within the line. */
  public get sectionRank(): number {
    return this.#id.sectionRank;
  }
}
