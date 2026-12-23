import { isPositiveInteger } from "../value-validation.ts";
import { canonicalRailwayLineCode } from "./line-code.ts";

/** Validate the one-based section rank used in stable identities. */
export function isRailwaySectionRank(value: unknown): value is number {
  return isPositiveInteger(value);
}

export class RailwaySectionId {
  readonly #lineCode: string;
  readonly #sectionRank: number;

  /** Normalize the line code and enforce a usable one-based rank. */
  public constructor(lineCode: string | number, sectionRank: number) {
    if (!isRailwaySectionRank(sectionRank)) {
      throw new Error("Railway section rank must be a positive integer");
    }

    this.#lineCode = canonicalRailwayLineCode(lineCode);
    this.#sectionRank = sectionRank;
  }

  /** Provide the portable key used in GeoJSON and exchange records. */
  public get value(): string {
    return `${this.#lineCode}:${this.#sectionRank}`;
  }

  /** Expose the owning line for map and database consumers. */
  public get lineCode(): string {
    return this.#lineCode;
  }

  /** Expose the one-based section rank within the line. */
  public get sectionRank(): number {
    return this.#sectionRank;
  }
}
