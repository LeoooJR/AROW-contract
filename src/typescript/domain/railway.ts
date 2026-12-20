import { canonicalRailwayLineCode } from "./line-code.ts";
import { RailwaySection, type RailwaySectionInput } from "./railway-section.ts";
import { isNonEmptyString } from "../value-validation.ts";

export interface RailwayInput {
  readonly code: string | number;
  readonly name: string;
  readonly sections: readonly RailwaySectionInput[];
}

export class Railway {
  readonly #code: string;
  readonly #name: string;
  readonly #sections: readonly RailwaySection[];

  /** Build a complete line with a stable rank order and a common parent for its sections. */
  public constructor(input: RailwayInput) {
    if (!isNonEmptyString(input.name)) {
      throw new Error("Railway name must not be empty");
    }
    if (input.sections.length === 0) {
      throw new Error("Railway must contain at least one section");
    }

    this.#code = canonicalRailwayLineCode(input.code);
    this.#name = input.name;
    const sections = input.sections
      .map(
        /** Construct and order sections within their shared parent. */ (
          section: RailwaySectionInput,
        ): RailwaySection => new RailwaySection(this, section),
      )
      .sort(
        /** Construct and order sections within their shared parent. */ (
          left: RailwaySection,
          right: RailwaySection,
        ): number => left.sectionRank - right.sectionRank,
      );
    const ranks = new Set(
      sections.map(
        /** Index the expected geometry by the same identity stored in SQLite. */ (
          section: RailwaySection,
        ): number => section.sectionRank,
      ),
    );
    if (ranks.size !== sections.length) {
      throw new Error(`Railway ${this.#code} contains duplicate section ranks`);
    }
    this.#sections = Object.freeze(sections);
  }

  /** Expose the canonical key used in line search and section identities. */
  public get code(): string {
    return this.#code;
  }

  /** Expose the line name used in the catalogue and displayed on the map. */
  public get name(): string {
    return this.#name;
  }

  /** Expose the sections in rank order for deterministic navigation. */
  public get sections(): readonly RailwaySection[] {
    return this.#sections;
  }
}
