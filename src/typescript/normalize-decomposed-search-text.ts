import { unicode } from "./reference/search-unicode.generated.ts";

/** Remove search accents and apply the shared casing and whitespace rules. */
export function normalizeDecomposedSearchText(decomposed: string): string {
  const characters = [...decomposed.replace(/[\u0300-\u036f]/g, "")];
  return characters
    .map(
      /** Retain the context of each character when applying lowercase rules. */
      (character: string, index: number): string =>
        lowercaseCharacter(characters, character, index),
    )
    .join("")
    .trim();
}

/** Apply the contextual lowercase mapping for Greek final sigma. */
function lowercaseCharacter(
  characters: readonly string[],
  character: string,
  index: number,
): string {
  const isFinalSigma =
    character === "Σ" &&
    adjacentCased(characters, index, -1) &&
    !adjacentCased(characters, index, 1);
  return isFinalSigma ? "ς" : (unicode.lowercase[character] ?? character);
}

/** Skip case-ignorable characters when determining Greek sigma context. */
function adjacentCased(
  characters: readonly string[],
  index: number,
  direction: -1 | 1,
): boolean {
  for (
    let position = index + direction;
    position >= 0 && position < characters.length;
    position += direction
  ) {
    const character = characters[position];
    if (!inRanges(character, unicode.caseIgnorable))
      return inRanges(character, unicode.cased);
  }
  return false;
}

/** Search the sorted Unicode ranges for a casing property. */
function inRanges(
  character: string,
  ranges: readonly (readonly [number, number])[],
): boolean {
  const point = character.codePointAt(0)!;
  let low = 0;
  let high = ranges.length;
  const maxSteps = Math.ceil(Math.log2(ranges.length + 1));
  for (let step = 0; step < maxSteps && low < high; step++) {
    const middle = Math.floor((low + high) / 2);
    const [first, last] = ranges[middle];
    if (point < first) high = middle;
    else if (point > last) low = middle + 1;
    else return true;
  }
  return false;
}
