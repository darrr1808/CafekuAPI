import type { DatasetStore } from "../data/dataset.js";
import type { SimilarVenueSummary } from "../types/venue.js";
import { venueNotFound } from "../utils/errors.js";
import { toSimilarVenueSummary } from "../utils/projection.js";

export function getSimilarVenues(
  store: DatasetStore,
  venueId: string
): SimilarVenueSummary[] {
  if (!store.eligibleById.has(venueId)) {
    throw venueNotFound();
  }

  const resolvedIds = store.resolvedSimilarIdsById.get(venueId) ?? [];
  const results: SimilarVenueSummary[] = [];

  for (const targetId of resolvedIds) {
    const target = store.eligibleById.get(targetId);
    if (target) {
      results.push(toSimilarVenueSummary(target));
    }
  }

  return results;
}
