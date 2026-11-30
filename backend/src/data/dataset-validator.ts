import type { RawVenue } from "../types/venue.js";
import { isValidCoordinates } from "../utils/geo.js";

const VALID_DAYS = new Set([
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday"
]);

const OPENING_HOURS_PATTERN = /^(?:\d{2}:\d{2}-\d{2}:\d{2}|closed)$/i;

export interface DatasetValidationResult {
  valid: boolean;
  records: RawVenue[];
  errors: string[];
  warnings: string[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateDataset(raw: unknown): DatasetValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Array.isArray(raw)) {
    return {
      valid: false,
      records: [],
      errors: ["Dataset root value must be a JSON array."],
      warnings
    };
  }

  const seenIds = new Set<string>();
  const records: RawVenue[] = [];

  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (!isPlainObject(entry)) {
      errors.push(`Record at index ${i} is not a JSON object.`);
      continue;
    }

    const id = entry.id;
    if (typeof id !== "string" || id.trim().length === 0) {
      errors.push(`Record at index ${i} is missing a valid string id.`);
      continue;
    }

    if (seenIds.has(id)) {
      errors.push(`Duplicate canonical id detected: ${id}.`);
      continue;
    }
    seenIds.add(id);

    // Essential section checks
    if (!isPlainObject(entry.identity)) {
      errors.push(`Record ${id} is missing required object field: identity.`);
      continue;
    }
    if (!isPlainObject(entry.location)) {
      errors.push(`Record ${id} is missing required object field: location.`);
      continue;
    }
    if (!isPlainObject(entry.classification)) {
      errors.push(`Record ${id} is missing required object field: classification.`);
      continue;
    }

    // Soft integrity checks (nullable fields allowed; malformed values flagged)
    const identity = entry.identity;
    if (identity.name !== null && identity.name !== undefined && typeof identity.name !== "string") {
      warnings.push(`Record ${id}: identity.name is neither string nor null.`);
    }

    const location = entry.location;
    const lat = location.latitude;
    const lng = location.longitude;
    if ((lat !== null && lat !== undefined) || (lng !== null && lng !== undefined)) {
      if (!isValidCoordinates(lat, lng)) {
        warnings.push(`Record ${id}: invalid coordinate pair (${String(lat)}, ${String(lng)}).`);
      }
    }

    if (isPlainObject(entry.rating)) {
      const avg = entry.rating.average;
      if (avg !== null && avg !== undefined) {
        if (typeof avg !== "number" || !Number.isFinite(avg) || avg < 0 || avg > 5) {
          warnings.push(`Record ${id}: rating.average out of range (${String(avg)}).`);
        }
      }
      const reviewCount = entry.rating.review_count;
      if (reviewCount !== null && reviewCount !== undefined) {
        if (
          typeof reviewCount !== "number" ||
          !Number.isFinite(reviewCount) ||
          reviewCount < 0
        ) {
          warnings.push(`Record ${id}: rating.review_count must be non-negative.`);
        }
      }
    }

    if (isPlainObject(entry.customer_insights) && isPlainObject(entry.customer_insights.popular_times)) {
      for (const [day, slots] of Object.entries(entry.customer_insights.popular_times)) {
        if (!Array.isArray(slots)) {
          warnings.push(`Record ${id}: popular_times.${day} is not an array.`);
          continue;
        }
        for (const slot of slots) {
          if (!isPlainObject(slot)) continue;
          const hour = isPlainObject(slot.time) ? slot.time.hour : undefined;
          const popIndex = slot.popular_index;
          if (typeof hour !== "number" || !Number.isInteger(hour) || hour < 0 || hour > 23) {
            warnings.push(`Record ${id}: popular_times.${day} has invalid hour ${String(hour)}.`);
          }
          if (
            typeof popIndex !== "number" ||
            !Number.isFinite(popIndex) ||
            popIndex < 0 ||
            popIndex > 100
          ) {
            warnings.push(
              `Record ${id}: popular_times.${day} has out-of-range popular_index ${String(popIndex)}.`
            );
          }
        }
      }
    }

    if (isPlainObject(entry.geographic_context) && Array.isArray(entry.geographic_context.similar_venues)) {
      for (const sv of entry.geographic_context.similar_venues) {
        if (isPlainObject(sv) && sv.coffee_shop_id !== null && sv.coffee_shop_id !== undefined) {
          if (typeof sv.coffee_shop_id !== "string") {
            warnings.push(`Record ${id}: similar_venues contains non-string coffee_shop_id.`);
          }
        }
      }
    }

    if (isPlainObject(entry.opening_hours)) {
      for (const [day, range] of Object.entries(entry.opening_hours)) {
        if (!VALID_DAYS.has(day.toLowerCase())) {
          warnings.push(`Record ${id}: unexpected opening_hours day "${day}".`);
        }
        if (typeof range !== "string" || !OPENING_HOURS_PATTERN.test(range)) {
          warnings.push(`Record ${id}: unexpected opening_hours format for ${day}: "${String(range)}".`);
        }
      }
    }

    records.push(entry as unknown as RawVenue);
  }

  return {
    valid: errors.length === 0,
    records,
    errors,
    warnings
  };
}
