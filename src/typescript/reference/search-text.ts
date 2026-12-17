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

function inRanges(
  character: string,
  ranges: readonly (readonly [number, number])[],
): boolean {
  const point = character.codePointAt(0)!;
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const [first, last] = ranges[middle];
    if (point < first) high = middle;
    else if (point > last) low = middle + 1;
    else return true;
  }
  return false;
}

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

export function normalizeSearchText(value: string): string {
  const characters = [
    ...decomposedSearchText(value).replace(/[\u0300-\u036f]/g, ""),
  ];
  return characters
    .map((character, i) => {
      if (
        character === "Σ" &&
        adjacentCased(characters, i, -1) &&
        !adjacentCased(characters, i, 1)
      )
        return "ς";
      return unicode.lowercase[character] ?? character;
    })
    .join("")
    .trim();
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
