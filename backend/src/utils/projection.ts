import type {
  PublicVenueDetail,
  RawVenue,
  ResolvedSimilarVenueRef,
  ShopSummary,
  SimilarVenueSummary
} from "../types/venue.js";
import { isValidCoordinates } from "./geo.js";
import { extractValidImageUrls } from "./normalize.js";

export function toShopSummary(venue: RawVenue, distanceKm?: number): ShopSummary {
  const images = extractValidImageUrls(venue._extras?.images);
  const hasValidCoords = isValidCoordinates(
    venue.location?.latitude,
    venue.location?.longitude
  );

  const summary: ShopSummary = {
    id: venue.id,
    name: venue.identity?.name ?? null,
    venue_type: venue.identity?.venue_type ?? null,
    specialty_coffee: venue.identity?.specialty_coffee ?? null,
    district: venue.location?.district ?? null,
    neighborhood: venue.location?.neighborhood ?? null,
    rating: {
      average: venue.rating?.average ?? null,
      review_count: venue.rating?.review_count ?? null
    },
    amenities: Array.isArray(venue.amenities) ? [...venue.amenities] : [],
    location: {
      latitude: hasValidCoords ? venue.location.latitude : null,
      longitude: hasValidCoords ? venue.location.longitude : null
    },
    image_url: images[0] ?? null
  };

  if (typeof distanceKm === "number" && Number.isFinite(distanceKm)) {
    summary.distance_km = Math.round(distanceKm * 100) / 100;
  }

  return summary;
}

export function toSimilarVenueSummary(venue: RawVenue): SimilarVenueSummary {
  const images = extractValidImageUrls(venue._extras?.images);
  return {
    id: venue.id,
    name: venue.identity?.name ?? null,
    venue_type: venue.identity?.venue_type ?? null,
    specialty_coffee: venue.identity?.specialty_coffee ?? null,
    district: venue.location?.district ?? null,
    neighborhood: venue.location?.neighborhood ?? null,
    rating: {
      average: venue.rating?.average ?? null,
      review_count: venue.rating?.review_count ?? null
    },
    image_url: images[0] ?? null
  };
}

export function toPublicVenueDetail(
  venue: RawVenue,
  similarVenues: readonly ResolvedSimilarVenueRef[]
): PublicVenueDetail {
  const images = extractValidImageUrls(venue._extras?.images);

  return {
    id: venue.id,
    identity: { ...venue.identity, categories: [...venue.identity.categories], known_for: [...venue.identity.known_for] },
    location: {
      ...venue.location,
      discovered_areas: [...venue.location.discovered_areas]
    },
    contact: { ...venue.contact },
    rating: {
      ...venue.rating,
      distribution: venue.rating.distribution ? { ...venue.rating.distribution } : null
    },
    coffee_profile: {
      known_for: [...venue.coffee_profile.known_for],
      signature_drinks: [...venue.coffee_profile.signature_drinks],
      brewing_methods: [...venue.coffee_profile.brewing_methods],
      roasting_information: [...venue.coffee_profile.roasting_information],
      features: [...venue.coffee_profile.features]
    },
    amenities: [...venue.amenities],
    opening_hours: { ...venue.opening_hours },
    customer_insights: {
      ...venue.customer_insights,
      themes: [...venue.customer_insights.themes],
      popular_times: { ...venue.customer_insights.popular_times }
    },
    geographic_context: {
      nearby_landmarks: [...venue.geographic_context.nearby_landmarks],
      nearby_specialty_coffee_shops: venue.geographic_context.nearby_specialty_coffee_shops
        ? [...venue.geographic_context.nearby_specialty_coffee_shops]
        : null,
      similar_venues: similarVenues.map((entry) =>
        entry.unresolved
          ? { coffee_shop_id: entry.coffee_shop_id, unresolved: { ...entry.unresolved } }
          : { coffee_shop_id: entry.coffee_shop_id }
      )
    },
    classification: {
      coffee_relevance: venue.classification?.coffee_relevance ?? null,
      verification_status: venue.classification?.verification_status ?? null
    },
    source: {
      provider: venue.source?.provider ?? null,
      profile_url: venue.source?.profile_url ?? null,
      extracted_at: venue.source?.extracted_at ?? null,
      source_last_updated: venue.source?.source_last_updated ?? null
    },
    images
  };
}
