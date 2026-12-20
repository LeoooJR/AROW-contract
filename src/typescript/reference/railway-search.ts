import type { Railway } from "../domain/railway.ts";
import { normalizeDecomposedSearchText } from "../normalize-decomposed-search-text.ts";
import {
  compareCodePoints,
  decomposedSearchText,
  normalizeSearchText,
} from "./search-text.ts";

const DEFAULT_SEARCH_LIMIT = 20;
const MINIMUM_NAME_QUERY_LENGTH = 2;

interface RailwayName {
  readonly railway: Railway;
  readonly normalized: string;
  readonly decomposed: string;
}

/** Prepare a name once for matching and portable tie-breaking. */
function railwayName(railway: Railway): RailwayName {
  const decomposed = decomposedSearchText(railway.name);
  return {
    railway,
    normalized: normalizeDecomposedSearchText(decomposed),
    decomposed,
  };
}

/** Order normalized names and retain the decomposed spelling as the tie-breaker. */
function compareRailwayNames(left: RailwayName, right: RailwayName): number {
  return (
    compareCodePoints(left.normalized, right.normalized) ||
    compareCodePoints(left.decomposed, right.decomposed)
  );
}

/** Use language-independent railway name order in both apps. */
export function sortRailwaysByName(railways: readonly Railway[]): Railway[] {
  return railways
    .map(railwayName)
    .sort(compareRailwayNames)
    .map(
      /** Unwrap the ranked name and keep the original railway. */ ({
        railway,
      }: RailwayName): Railway => railway,
    );
}

/** Order by canonical line code for deterministic numeric results. */
export function sortRailwaysByCode(railways: readonly Railway[]): Railway[] {
  return [...railways].sort(
    /** Compare code points for portable code order. */ (
      left: Railway,
      right: Railway,
    ): number => compareCodePoints(left.code, right.code),
  );
}

/** Distinguish an SNCF code prefix from a railway name query. */
function isCodeQuery(query: string): boolean {
  return /^\d+$/.test(query);
}

/** Apply the catalogue's minimum input lengths before matching. */
function isNormalizedQueryReady(query: string): boolean {
  return (
    query.length > 0 &&
    (isCodeQuery(query) || query.length >= MINIMUM_NAME_QUERY_LENGTH)
  );
}

/** Let callers defer catalogue search until enough input is present. */
export function isRailwayQueryReady(query: string): boolean {
  return isNormalizedQueryReady(normalizeSearchText(query));
}

interface RailwayNameMatch extends RailwayName {
  readonly startsWithQuery: boolean;
}

/** Rank name-prefix matches before other matches with the same search term. */
function compareNameMatches(
  left: RailwayNameMatch,
  right: RailwayNameMatch,
): number {
  if (left.startsWithQuery === right.startsWithQuery) {
    return compareRailwayNames(left, right);
  }
  return left.startsWithQuery ? -1 : 1;
}

/** Prepare matching names and the prefix flag used to rank them. */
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

/** Match line-code prefixes or rank railway names by prefix and portable name order. */
export function searchRailways(
  railways: readonly Railway[],
  query: string,
  limit: number = DEFAULT_SEARCH_LIMIT,
): readonly Railway[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!isNormalizedQueryReady(normalizedQuery)) {
    return [];
  }

  if (isCodeQuery(normalizedQuery)) {
    return sortRailwaysByCode(
      railways.filter(
        /** Retain lines whose canonical code starts with the query. */ (
          railway: Railway,
        ): boolean => railway.code.startsWith(normalizedQuery),
      ),
    ).slice(0, limit);
  }

  return findNameMatches(railways, normalizedQuery)
    .sort(compareNameMatches)
    .slice(0, limit)
    .map(
      /** Return the original railway records after ranking. */ ({
        railway,
      }: RailwayNameMatch): Railway => railway,
    );
}
