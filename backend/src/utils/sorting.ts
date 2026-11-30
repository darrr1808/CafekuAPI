import type { SortField, SortOrder } from "../types/api.js";
import type { RawVenue } from "../types/venue.js";
import { normalizeText } from "./normalize.js";

function compareStrings(a: string, b: string): number {
  return a.localeCompare(b, "en", { sensitivity: "base" });
}

function compareByNameAndId(a: RawVenue, b: RawVenue, order: SortOrder = "asc"): number {
  const nameA = normalizeText(a.identity?.name);
  const nameB = normalizeText(b.identity?.name);

  if (!nameA && !nameB) {
    return a.id.localeCompare(b.id);
  }
  if (!nameA) return 1;
  if (!nameB) return -1;

  const cmp = compareStrings(nameA, nameB);
  if (cmp !== 0) {
    return order === "asc" ? cmp : -cmp;
  }
  return a.id.localeCompare(b.id);
}

function compareNullableNumbers(
  aVal: number | null | undefined,
  bVal: number | null | undefined,
  order: SortOrder
): number {
  const aMissing = typeof aVal !== "number" || !Number.isFinite(aVal);
  const bMissing = typeof bVal !== "number" || !Number.isFinite(bVal);

  // Missing numeric values always appear last regardless of sort direction
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;

  if (aVal === bVal) return 0;
  return order === "asc" ? aVal - bVal : bVal - aVal;
}

export function sortVenues(
  venues: readonly RawVenue[],
  sort: SortField,
  order: SortOrder,
  distancesById?: ReadonlyMap<string, number>
): RawVenue[] {
  const copy = [...venues];

  copy.sort((a, b) => {
    if (sort === "name") {
      return compareByNameAndId(a, b, order);
    }

    let cmp = 0;
    if (sort === "rating") {
      cmp = compareNullableNumbers(a.rating?.average, b.rating?.average, order);
    } else if (sort === "review_count") {
      cmp = compareNullableNumbers(a.rating?.review_count, b.rating?.review_count, order);
    } else if (sort === "distance") {
      cmp = compareNullableNumbers(
        distancesById?.get(a.id),
        distancesById?.get(b.id),
        order
      );
    }

    if (cmp !== 0) return cmp;
    return compareByNameAndId(a, b, "asc");
  });

  return copy;
}
