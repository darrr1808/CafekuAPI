import fs from "node:fs";
import path from "node:path";
import { BACKEND_ROOT } from "../config/env.js";
import type {
  DatasetInsights,
  DatasetMeta,
  RawVenue,
  ResolvedSimilarVenueRef
} from "../types/venue.js";
import { datasetUnavailable } from "../utils/errors.js";
import { isValidCoordinates } from "../utils/geo.js";
import {
  normalizeDistrict,
  normalizeProfileUrl,
  normalizeText,
  normalizeToken
} from "../utils/normalize.js";
import { validateDataset } from "./dataset-validator.js";

const DATASET_NAME = "Jakarta Coffee Shops";
const DATASET_VERSION = "1.0.0";

export interface DatasetOptions {
  includeNeedsReview?: boolean;
}

export function isVenueEligible(
  venue: RawVenue,
  includeNeedsReview = false
): boolean {
  const relevance = venue.classification?.coffee_relevance;
  const status = venue.classification?.verification_status;

  if (relevance !== "relevant") {
    return false;
  }
  if (status === "excluded") {
    return false;
  }
  if (!includeNeedsReview && status === "needs_review") {
    return false;
  }
  return true;
}

function buildSearchHaystack(venue: RawVenue): string {
  const parts: Array<string | null | undefined> = [
    venue.identity?.name,
    venue.identity?.brand_name,
    venue.identity?.branch_name,
    ...(venue.identity?.categories ?? []),
    ...(venue.identity?.known_for ?? []),
    venue.location?.district,
    venue.location?.neighborhood,
    venue.location?.address,
    ...(venue.coffee_profile?.known_for ?? []),
    ...(venue.coffee_profile?.signature_drinks ?? []),
    ...(venue.coffee_profile?.brewing_methods ?? []),
    ...(venue.coffee_profile?.features ?? []),
    ...(venue.amenities ?? [])
  ];

  const normalized = parts
    .map((part) => normalizeText(part))
    .filter((part) => part.length > 0);

  return normalized.join(" ");
}

function computeInsights(eligibleRecords: readonly RawVenue[]): DatasetInsights {
  let specialtyCoffeeVenues = 0;
  const venueTypeDistribution: Record<string, number> = {};
  const districtDistribution: Record<string, number> = {};
  const neighborhoodDistribution: Record<string, number> = {};
  const amenityDistribution: Record<string, number> = {};

  let ratedVenues = 0;
  let unratedVenues = 0;
  let ratingSum = 0;
  let totalReviews = 0;
  const ratingBuckets: Record<string, number> = {
    "5": 0,
    "4": 0,
    "3": 0,
    "2": 0,
    "1": 0
  };

  let venuesWithCoordinates = 0;
  let venuesWithoutCoordinates = 0;

  for (const venue of eligibleRecords) {
    if (venue.identity?.specialty_coffee === true) {
      specialtyCoffeeVenues += 1;
    }

    const venueType = venue.identity?.venue_type;
    if (typeof venueType === "string" && venueType.trim().length > 0) {
      venueTypeDistribution[venueType] = (venueTypeDistribution[venueType] ?? 0) + 1;
    }

    const district = venue.location?.district;
    if (typeof district === "string" && district.trim().length > 0) {
      districtDistribution[district] = (districtDistribution[district] ?? 0) + 1;
    }

    const neighborhood = venue.location?.neighborhood;
    if (typeof neighborhood === "string" && neighborhood.trim().length > 0) {
      neighborhoodDistribution[neighborhood] =
        (neighborhoodDistribution[neighborhood] ?? 0) + 1;
    }

    // Deduplicate amenities per venue so one venue is never counted twice
    const uniqueAmenities = new Set<string>();
    for (const amenity of venue.amenities ?? []) {
      if (typeof amenity === "string" && amenity.trim().length > 0) {
        uniqueAmenities.add(amenity.trim());
      }
    }
    for (const amenity of uniqueAmenities) {
      amenityDistribution[amenity] = (amenityDistribution[amenity] ?? 0) + 1;
    }

    const avg = venue.rating?.average;
    const revCount = venue.rating?.review_count;
    if (typeof avg === "number" && Number.isFinite(avg)) {
      ratedVenues += 1;
      ratingSum += avg;
      const bucket = String(Math.min(5, Math.max(1, Math.floor(avg))));
      ratingBuckets[bucket] = (ratingBuckets[bucket] ?? 0) + 1;
    } else {
      unratedVenues += 1;
    }

    if (typeof revCount === "number" && Number.isFinite(revCount) && revCount >= 0) {
      totalReviews += revCount;
    }

    if (isValidCoordinates(venue.location?.latitude, venue.location?.longitude)) {
      venuesWithCoordinates += 1;
    } else {
      venuesWithoutCoordinates += 1;
    }
  }

  return {
    total_venues: eligibleRecords.length,
    specialty_coffee_venues: specialtyCoffeeVenues,
    venue_type_distribution: venueTypeDistribution,
    district_distribution: districtDistribution,
    neighborhood_distribution: neighborhoodDistribution,
    amenity_distribution: amenityDistribution,
    rating_summary: {
      rated_venues: ratedVenues,
      unrated_venues: unratedVenues,
      average_rating:
        ratedVenues > 0 ? Math.round((ratingSum / ratedVenues) * 100) / 100 : null,
      total_reviews: totalReviews,
      rating_distribution: ratingBuckets
    },
    geographic_summary: {
      venues_with_coordinates: venuesWithCoordinates,
      venues_without_coordinates: venuesWithoutCoordinates
    }
  };
}

function computeMeta(
  allRecords: readonly RawVenue[],
  eligibleRecords: readonly RawVenue[]
): DatasetMeta {
  let provider: string | null = null;
  let lastExtractedAt: string | null = null;
  let lastExtractedTime = Number.NEGATIVE_INFINITY;

  for (const record of allRecords) {
    if (!provider && typeof record.source?.provider === "string" && record.source.provider.trim()) {
      provider = record.source.provider.trim();
    }

    const extractedAt = record.source?.extracted_at;
    if (typeof extractedAt === "string" && extractedAt.trim()) {
      const parsedTime = Date.parse(extractedAt);
      if (Number.isFinite(parsedTime) && parsedTime > lastExtractedTime) {
        lastExtractedTime = parsedTime;
        lastExtractedAt = extractedAt;
      }
    }
  }

  return {
    dataset_name: DATASET_NAME,
    source: provider,
    total_records: allRecords.length,
    eligible_records: eligibleRecords.length,
    last_extracted_at: lastExtractedAt,
    dataset_version: DATASET_VERSION
  };
}

export class DatasetStore {
  public readonly allRecords: readonly RawVenue[];
  public readonly eligibleRecords: readonly RawVenue[];
  public readonly venueById: ReadonlyMap<string, RawVenue>;
  public readonly eligibleById: ReadonlyMap<string, RawVenue>;
  public readonly idByProfileUrl: ReadonlyMap<string, string>;
  public readonly similarRefsById: ReadonlyMap<string, readonly ResolvedSimilarVenueRef[]>;
  public readonly resolvedSimilarIdsById: ReadonlyMap<string, readonly string[]>;
  public readonly searchIndexById: ReadonlyMap<string, string>;
  public readonly amenityTokensById: ReadonlyMap<string, ReadonlySet<string>>;
  public readonly categoryTokensById: ReadonlyMap<string, ReadonlySet<string>>;
  public readonly districtNormalizedById: ReadonlyMap<string, string>;
  public readonly meta: DatasetMeta;
  public readonly insights: DatasetInsights;
  public readonly warnings: readonly string[];

  constructor(
    records: readonly RawVenue[],
    options: DatasetOptions = {},
    warnings: readonly string[] = []
  ) {
    const includeNeedsReview = options.includeNeedsReview ?? false;

    this.allRecords = Object.freeze([...records]);
    this.warnings = Object.freeze([...warnings]);

    const venueById = new Map<string, RawVenue>();
    const eligibleById = new Map<string, RawVenue>();
    const idByProfileUrl = new Map<string, string>();
    const eligibleList: RawVenue[] = [];

    for (const venue of this.allRecords) {
      venueById.set(venue.id, venue);

      const normalizedUrl = normalizeProfileUrl(venue.source?.profile_url);
      if (normalizedUrl && !idByProfileUrl.has(normalizedUrl)) {
        idByProfileUrl.set(normalizedUrl, venue.id);
      }

      if (isVenueEligible(venue, includeNeedsReview)) {
        eligibleList.push(venue);
        eligibleById.set(venue.id, venue);
      }
    }

    this.eligibleRecords = Object.freeze(eligibleList);
    this.venueById = venueById;
    this.eligibleById = eligibleById;
    this.idByProfileUrl = idByProfileUrl;

    const similarRefsById = new Map<string, readonly ResolvedSimilarVenueRef[]>();
    const resolvedSimilarIdsById = new Map<string, readonly string[]>();
    const searchIndexById = new Map<string, string>();
    const amenityTokensById = new Map<string, ReadonlySet<string>>();
    const categoryTokensById = new Map<string, ReadonlySet<string>>();
    const districtNormalizedById = new Map<string, string>();

    for (const venue of this.eligibleRecords) {
      searchIndexById.set(venue.id, buildSearchHaystack(venue));

      const amenityTokens = new Set<string>();
      for (const amenity of venue.amenities ?? []) {
        const text = normalizeText(amenity);
        const token = normalizeToken(amenity);
        if (text) amenityTokens.add(text);
        if (token) amenityTokens.add(token);
      }
      for (const feature of venue.coffee_profile?.features ?? []) {
        const text = normalizeText(feature);
        const token = normalizeToken(feature);
        if (text) amenityTokens.add(text);
        if (token) amenityTokens.add(token);
      }
      amenityTokensById.set(venue.id, amenityTokens);

      const categoryTokens = new Set<string>();
      for (const category of venue.identity?.categories ?? []) {
        const text = normalizeText(category);
        const token = normalizeToken(category);
        if (text) categoryTokens.add(text);
        if (token) categoryTokens.add(token);
      }
      categoryTokensById.set(venue.id, categoryTokens);

      districtNormalizedById.set(venue.id, normalizeDistrict(venue.location?.district));

      // Resolve similar_venues once at startup from coffee_shop_id OR profile_url
      const refs: ResolvedSimilarVenueRef[] = [];
      const resolvedIds: string[] = [];
      const seenResolved = new Set<string>();

      for (const rawRef of venue.geographic_context?.similar_venues ?? []) {
        let resolvedId: string | null = null;

        if (typeof rawRef.coffee_shop_id === "string" && rawRef.coffee_shop_id.trim()) {
          resolvedId = rawRef.coffee_shop_id.trim();
        } else {
          const refUrl = normalizeProfileUrl(
            rawRef.profile_url ?? rawRef.unresolved?.source_profile_url
          );
          if (refUrl) {
            resolvedId = idByProfileUrl.get(refUrl) ?? null;
          }
        }

        // Only expose resolved IDs that exist, are eligible, and are not self-references
        if (resolvedId && resolvedId !== venue.id && eligibleById.has(resolvedId)) {
          if (!seenResolved.has(resolvedId)) {
            seenResolved.add(resolvedId);
            resolvedIds.push(resolvedId);
            refs.push({ coffee_shop_id: resolvedId });
          }
        } else if (!resolvedId) {
          refs.push({
            coffee_shop_id: null,
            unresolved: {
              name: rawRef.unresolved?.name ?? rawRef.name ?? null,
              source_profile_url:
                rawRef.unresolved?.source_profile_url ?? rawRef.profile_url ?? null
            }
          });
        }
      }

      similarRefsById.set(venue.id, Object.freeze(refs));
      resolvedSimilarIdsById.set(venue.id, Object.freeze(resolvedIds));
    }

    this.similarRefsById = similarRefsById;
    this.resolvedSimilarIdsById = resolvedSimilarIdsById;
    this.searchIndexById = searchIndexById;
    this.amenityTokensById = amenityTokensById;
    this.categoryTokensById = categoryTokensById;
    this.districtNormalizedById = districtNormalizedById;
    this.meta = Object.freeze(computeMeta(this.allRecords, this.eligibleRecords));
    this.insights = Object.freeze(computeInsights(this.eligibleRecords));
  }
}

export function resolveDefaultDatasetPath(explicitPath?: string): string {
  if (explicitPath) {
    return path.resolve(explicitPath);
  }

  const candidates = [
    path.resolve(BACKEND_ROOT, "..", "data", "normalized", "jakarta-coffee-shops.json"),
    path.resolve(BACKEND_ROOT, "data", "normalized", "jakarta-coffee-shops.json"),
    path.resolve(BACKEND_ROOT, "data", "jakarta-coffee-shops.json"),
    path.resolve(process.cwd(), "data", "normalized", "jakarta-coffee-shops.json"),
    path.resolve(process.cwd(), "..", "data", "normalized", "jakarta-coffee-shops.json")
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return candidates[0]!;
}

export function loadDatasetFromFile(
  filePath: string,
  options: DatasetOptions = {}
): DatasetStore {
  let rawText: string;
  try {
    rawText = fs.readFileSync(filePath, "utf-8");
  } catch (error) {
    console.error("[dataset] Failed to read dataset file:", error instanceof Error ? error.message : error);
    throw datasetUnavailable();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    console.error("[dataset] Failed to parse dataset JSON:", error instanceof Error ? error.message : error);
    throw datasetUnavailable();
  }

  const validation = validateDataset(parsed);
  if (!validation.valid) {
    console.error("[dataset] Dataset validation failed:", validation.errors.slice(0, 10));
    throw datasetUnavailable();
  }

  if (validation.warnings.length > 0 && process.env.NODE_ENV !== "test") {
    console.warn(
      `[dataset] Loaded with ${validation.warnings.length} validation warning(s).`
    );
  }

  return new DatasetStore(validation.records, options, validation.warnings);
}

export interface DatasetProvider {
  getStore(): DatasetStore;
}

export function createCachedDatasetProvider(
  explicitPath?: string,
  options: DatasetOptions = {}
): DatasetProvider {
  let cachedStore: DatasetStore | null = null;
  let loadFailed = false;

  return {
    getStore(): DatasetStore {
      if (cachedStore) {
        return cachedStore;
      }
      if (loadFailed) {
        throw datasetUnavailable();
      }

      try {
        const resolvedPath = resolveDefaultDatasetPath(explicitPath);
        cachedStore = loadDatasetFromFile(resolvedPath, options);
        return cachedStore;
      } catch {
        loadFailed = true;
        throw datasetUnavailable();
      }
    }
  };
}
