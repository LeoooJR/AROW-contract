import type { Railway } from "../domain/railway.ts";
import { normalizeDecomposedSearchText } from "../internal/normalize-decomposed-search-text.ts";
import {
  compareCodePoints,
  decomposedSearchText,
  normalizeSearchText,
} from "./search-text.ts";

function railwayName(railway: Railway) {
  const decomposed = decomposedSearchText(railway.name);
  return {
    railway,
    normalized: normalizeDecomposedSearchText(decomposed),
    decomposed,
  };
}

type RailwayName = ReturnType<typeof railwayName>;

function compareRailwayNames(left: RailwayName, right: RailwayName): number {
  return (
    compareCodePoints(left.normalized, right.normalized) ||
    compareCodePoints(left.decomposed, right.decomposed)
  );
}

export function sortRailwaysByName(railways: readonly Railway[]): Railway[] {
  return railways
    .map(railwayName)
    .sort(compareRailwayNames)
    .map(({ railway }) => railway);
}

export function sortRailwaysByCode(railways: readonly Railway[]): Railway[] {
  return [...railways].sort((left, right) =>
    compareCodePoints(left.code, right.code),
  );
}

function isCodeQuery(query: string): boolean {
  return /^\d+$/.test(query);
}

function isNormalizedQueryReady(query: string): boolean {
  return query.length > 0 && (isCodeQuery(query) || query.length >= 2);
}

export function isRailwayQueryReady(query: string): boolean {
  return isNormalizedQueryReady(normalizeSearchText(query));
}

interface RailwayNameMatch extends RailwayName {
  readonly startsWithQuery: boolean;
}

function compareNameMatches(
  left: RailwayNameMatch,
  right: RailwayNameMatch,
): number {
  if (left.startsWithQuery === right.startsWithQuery) {
    return compareRailwayNames(left, right);
  }
  return left.startsWithQuery ? -1 : 1;
}

function findNameMatches(
  railways: readonly Railway[],
  normalizedQuery: string,
): RailwayNameMatch[] {
  const matches: RailwayNameMatch[] = [];
  for (const railway of railways) {
    const name = railwayName(railway);
    if (name.normalized.includes(normalizedQuery)) {
      matches.push({
        ...name,
        startsWithQuery: name.normalized.startsWith(normalizedQuery),
      });
    }
  }
  return matches;
}

export function searchRailways(
  railways: readonly Railway[],
  query: string,
  limit = 20,
): readonly Railway[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!isNormalizedQueryReady(normalizedQuery)) {
    return [];
  }

  if (isCodeQuery(normalizedQuery)) {
    return sortRailwaysByCode(
      railways.filter((railway) => railway.code.startsWith(normalizedQuery)),
    ).slice(0, limit);
  }

  return findNameMatches(railways, normalizedQuery)
    .sort(compareNameMatches)
    .slice(0, limit)
    .map(({ railway }) => railway);
}
