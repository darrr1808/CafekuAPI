import type { DatasetStore } from "../data/dataset.js";
import { normalizeText } from "../utils/normalize.js";

export function tokenizeQuery(rawQuery: string): string[] {
  const normalized = normalizeText(rawQuery);
  if (!normalized) return [];
  return normalized.split(" ").filter((token) => token.length > 0);
}

export function matchesSearchQuery(
  store: DatasetStore,
  venueId: string,
  queryTokens: readonly string[]
): boolean {
  if (queryTokens.length === 0) return true;
  const haystack = store.searchIndexById.get(venueId) ?? "";
  if (!haystack) return false;

  for (const token of queryTokens) {
    if (!haystack.includes(token)) {
      return false;
    }
  }
  return true;
}
