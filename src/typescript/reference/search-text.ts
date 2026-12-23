import { normalizeDecomposedSearchText } from "../normalize-decomposed-search-text.ts";
import { unicode } from "./search-unicode.generated.ts";

/** Build a canonical decomposition using the packaged Unicode version. */
export function decomposedSearchText(value: string): string {
  const characters: string[] = [];
  for (const character of value) appendDecomposition(character, characters);
  for (let index = 1; index < characters.length; index++) {
    const character = characters[index];
    const combining = unicode.combiningClass[character] ?? 0;
    if (combining !== 0)
      insertCombiningCharacter(characters, index, character, combining);
  }
  return characters.join("");
}

/** Expand the pinned Unicode decomposition tree in its defined order, including algorithmic Hangul. */
function appendDecomposition(character: string, output: string[]): void {
  const syllable = character.codePointAt(0)! - 0xac00;
  if (syllable >= 0 && syllable < 11172) {
    output.push(String.fromCodePoint(0x1100 + Math.floor(syllable / 588)));
    output.push(
      String.fromCodePoint(0x1161 + Math.floor((syllable % 588) / 28)),
    );
    if (syllable % 28 !== 0)
      output.push(String.fromCodePoint(0x11a7 + (syllable % 28)));
    return;
  }
  const decomposition = unicode.decomposition[character];
  if (decomposition === undefined) output.push(character);
  else for (const part of decomposition) appendDecomposition(part, output);
}

/** Keep combining marks in stable canonical order within their starter. */
function insertCombiningCharacter(
  characters: string[],
  index: number,
  character: string,
  combining: number,
): void {
  for (let position = index; position > 0; position--) {
    const previous = characters[position - 1];
    if ((unicode.combiningClass[previous] ?? 0) <= combining) {
      characters[position] = character;
      return;
    }
    characters[position] = previous;
  }
  characters[0] = character;
}

/** Build the value used for case- and accent-insensitive railway search. */
export function normalizeSearchText(value: string): string {
  return normalizeDecomposedSearchText(decomposedSearchText(value));
}

// ECMAScript's native string ordering compares UTF-16 code units.
/** Compare Unicode code points so supplementary characters sort identically in both packages. */
export function compareCodePoints(left: string, right: string): number {
  const leftPoints = [...left];
  const rightPoints = [...right];
  for (
    let index = 0;
    index < Math.min(leftPoints.length, rightPoints.length);
    index++
  ) {
    const difference =
      leftPoints[index].codePointAt(0)! - rightPoints[index].codePointAt(0)!;
    if (difference !== 0) return difference;
  }
  return leftPoints.length - rightPoints.length;
}
