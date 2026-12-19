import { unicode } from "../reference/search-unicode.generated.ts";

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

export function normalizeDecomposedSearchText(decomposed: string): string {
  const characters = [...decomposed.replace(/[\u0300-\u036f]/g, "")];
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
