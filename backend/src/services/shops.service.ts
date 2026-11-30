import type { DatasetStore } from "../data/dataset.js";
import type { PaginatedResponse, ShopsQuery } from "../types/api.js";
import type { PublicVenueDetail, RawVenue, ShopSummary } from "../types/venue.js";
import { venueNotFound } from "../utils/errors.js";
import {
  haversineDistanceKm,
  isValidCoordinates,
  isWithinBoundingBox
} from "../utils/geo.js";
import {
  normalizeDistrict,
  normalizeText,
  normalizeToken
} from "../utils/normalize.js";
import { paginate } from "../utils/pagination.js";
import { toPublicVenueDetail, toShopSummary } from "../utils/projection.js";
import { sortVenues } from "../utils/sorting.js";
import { matchesSearchQuery, tokenizeQuery } from "./search.service.js";

export function listShops(
  store: DatasetStore,
  query: ShopsQuery
): PaginatedResponse<ShopSummary> {
  const queryTokens = query.q ? tokenizeQuery(query.q) : [];
  const venueTypeText = query.venue_type ? normalizeText(query.venue_type) : "";
  const venueTypeToken = query.venue_type ? normalizeToken(query.venue_type) : "";
  const districtNorm = query.district ? normalizeDistrict(query.district) : "";
  const neighborhoodNorm = query.neighborhood ? normalizeText(query.neighborhood) : "";
  const categoryText = query.category ? normalizeText(query.category) : "";
  const categoryToken = query.category ? normalizeToken(query.category) : "";
  const requiredAmenities = (query.amenities ?? []).map((item) => ({
    text: normalizeText(item),
    token: normalizeToken(item)
  }));

  const distancesById = query.radius ? new Map<string, number>() : undefined;
  const filtered: RawVenue[] = [];

  for (const venue of store.eligibleRecords) {
    if (queryTokens.length > 0 && !matchesSearchQuery(store, venue.id, queryTokens)) {
      continue;
    }

    if (query.venue_type !== undefined) {
      const actualText = normalizeText(venue.identity?.venue_type);
      const actualToken = normalizeToken(venue.identity?.venue_type);
      if (actualText !== venueTypeText && actualToken !== venueTypeToken) {
        continue;
      }
    }

    if (query.specialty_coffee !== undefined) {
      if (venue.identity?.specialty_coffee !== query.specialty_coffee) {
        continue;
      }
    }

    if (query.district !== undefined) {
      const actualDistrict = store.districtNormalizedById.get(venue.id) ?? "";
      if (!actualDistrict || actualDistrict !== districtNorm) {
        continue;
      }
    }

    if (query.neighborhood !== undefined) {
      const actualNeighborhood = normalizeText(venue.location?.neighborhood);
      if (!actualNeighborhood || actualNeighborhood !== neighborhoodNorm) {
        continue;
      }
    }

    if (query.category !== undefined) {
      const venueCategories = store.categoryTokensById.get(venue.id);
      if (
        !venueCategories ||
        (!venueCategories.has(categoryText) && !venueCategories.has(categoryToken))
      ) {
        continue;
      }
    }

    if (requiredAmenities.length > 0) {
      const venueAmenities = store.amenityTokensById.get(venue.id);
      if (!venueAmenities) continue;
      let hasAll = true;
      for (const req of requiredAmenities) {
        if (!venueAmenities.has(req.text) && !venueAmenities.has(req.token)) {
          hasAll = false;
          break;
        }
      }
      if (!hasAll) continue;
    }

    const ratingAvg = venue.rating?.average;
    const hasValidRating = typeof ratingAvg === "number" && Number.isFinite(ratingAvg);
    const reviewCount = venue.rating?.review_count;
    const hasValidReviews = typeof reviewCount === "number" && Number.isFinite(reviewCount);

    if (query.has_rating !== undefined) {
      if (query.has_rating !== hasValidRating) {
        continue;
      }
    }

    if (query.min_rating !== undefined) {
      if (!hasValidRating || ratingAvg < query.min_rating) {
        continue;
      }
    }

    if (query.min_reviews !== undefined) {
      if (!hasValidReviews || reviewCount < query.min_reviews) {
        continue;
      }
    }

    const lat = venue.location?.latitude;
    const lng = venue.location?.longitude;
    const hasValidCoords = isValidCoordinates(lat, lng);

    if (query.has_coordinates !== undefined) {
      if (query.has_coordinates !== hasValidCoords) {
        continue;
      }
    }

    if (query.bbox) {
      if (!hasValidCoords || !isWithinBoundingBox(lat, lng as number, query.bbox)) {
        continue;
      }
    }

    if (query.radius && distancesById) {
      if (!hasValidCoords) {
        continue;
      }
      const distKm = haversineDistanceKm(
        query.radius.lat,
        query.radius.lng,
        lat,
        lng as number
      );
      if (distKm > query.radius.radius_km) {
        continue;
      }
      distancesById.set(venue.id, distKm);
    }

    filtered.push(venue);
  }

  const sorted = sortVenues(filtered, query.sort, query.order, distancesById);
  const pageResult = paginate(sorted, query.page, query.limit);

  return {
    data: pageResult.data.map((venue) =>
      toShopSummary(venue, distancesById?.get(venue.id))
    ),
    pagination: pageResult.pagination
  };
}

export function getShopById(store: DatasetStore, id: string): PublicVenueDetail {
  const venue = store.eligibleById.get(id);
  if (!venue) {
    throw venueNotFound();
  }

  const similarRefs = store.similarRefsById.get(id) ?? [];
  return toPublicVenueDetail(venue, similarRefs);
}
