import { normalizeDecomposedSearchText } from "../internal/normalize-decomposed-search-text.ts";
import { unicode } from "./search-unicode.generated.ts";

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

export function decomposedSearchText(value: string): string {
  const characters: string[] = [];
  for (const character of value) appendDecomposition(character, characters);
  for (let index = 1; index < characters.length; index++) {
    const character = characters[index];
    const combining = unicode.combiningClass[character] ?? 0;
    if (combining === 0) continue;
    let position = index;
    while (
      position > 0 &&
      (unicode.combiningClass[characters[position - 1]] ?? 0) > combining
    ) {
      characters[position] = characters[position - 1];
      position--;
    }
    characters[position] = character;
  }
  return characters.join("");
}

export function normalizeSearchText(value: string): string {
  return normalizeDecomposedSearchText(decomposedSearchText(value));
}

// ECMAScript's native string ordering compares UTF-16 code units.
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
