import type { DatasetStore } from "../data/dataset.js";
import type { DatasetInsights } from "../types/venue.js";

export function getInsights(store: DatasetStore): DatasetInsights {
  return store.insights;
}
