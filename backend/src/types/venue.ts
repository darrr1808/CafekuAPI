export interface VenueIdentity {
  name: string | null;
  brand_name: string | null;
  branch_name: string | null;
  venue_type: string | null;
  categories: string[];
  specialty_coffee: boolean | null;
  chain: string | boolean | null;
  description: string | null;
  known_for: string[];
}

export interface VenueLocation {
  country: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  neighborhood: string | null;
  discovered_areas: string[];
  address: string | null;
  postal_code: string | null;
  latitude: number | null;
  longitude: number | null;
  nearest_landmark: string | null;
  landmark_distance_m: number | null;
  walking_time_minutes: number | null;
}

export interface VenueContact {
  phone: string | null;
  website: string | null;
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
  youtube: string | null;
  whatsapp: string | null;
  email: string | null;
}

export interface RatingDistribution {
  "5": number | null;
  "4": number | null;
  "3": number | null;
  "2": number | null;
  "1": number | null;
}

export interface VenueRating {
  average: number | null;
  review_count: number | null;
  distribution: RatingDistribution | Record<string, number | null> | null;
  distribution_matches_total: boolean | null;
  percentile: number | null;
  comparison_group_size: number | null;
}

export interface VenueCoffeeProfile {
  known_for: string[];
  signature_drinks: string[];
  brewing_methods: string[];
  roasting_information: string[];
  features: string[];
}

export interface PopularTimeSlot {
  time: {
    hour: number;
  };
  popular_index: number;
}

export interface VenueCustomerInsights {
  themes: string[];
  busiest_day: string | null;
  busiest_period: string | null;
  quietest_day: string | null;
  quietest_period: string | null;
  popular_times: Record<string, PopularTimeSlot[]>;
}

export interface RawSimilarVenue {
  coffee_shop_id?: string | null;
  name?: string | null;
  profile_url?: string | null;
  unresolved?: {
    name?: string | null;
    source_profile_url?: string | null;
  };
}

export interface ResolvedSimilarVenueRef {
  coffee_shop_id: string | null;
  unresolved?: {
    name: string | null;
    source_profile_url: string | null;
  };
}

export interface VenueGeographicContext {
  nearby_landmarks: string[];
  nearby_specialty_coffee_shops: string[] | null;
  similar_venues: RawSimilarVenue[];
}

export interface PublicGeographicContext {
  nearby_landmarks: string[];
  nearby_specialty_coffee_shops: string[] | null;
  similar_venues: ResolvedSimilarVenueRef[];
}

export interface VenueClassification {
  coffee_relevance: string | null;
  verification_status: string | null;
  exclusion_reason: string | null;
}

export interface PublicClassification {
  coffee_relevance: string | null;
  verification_status: string | null;
}

export interface VenueSource {
  provider: string | null;
  directory_url?: string | null;
  profile_url: string | null;
  extracted_at: string | null;
  source_last_updated: string | null;
  extraction_status?: string | null;
  missing_fields?: string[];
  extraction_errors?: unknown[];
}

export interface PublicSource {
  provider: string | null;
  profile_url: string | null;
  extracted_at: string | null;
  source_last_updated: string | null;
}

export interface VenueExtras {
  category_url?: string | null;
  dietary_raw?: string[];
  customers_say?: string | null;
  admin_city?: string | null;
  hours_note?: string | null;
  listing_id?: number | string | null;
  images?: unknown;
  facet_tags?: string[];
  [key: string]: unknown;
}

export interface RawVenue {
  id: string;
  identity: VenueIdentity;
  location: VenueLocation;
  contact: VenueContact;
  rating: VenueRating;
  coffee_profile: VenueCoffeeProfile;
  amenities: string[];
  opening_hours: Record<string, string>;
  customer_insights: VenueCustomerInsights;
  geographic_context: VenueGeographicContext;
  classification: VenueClassification;
  source: VenueSource;
  _extras?: VenueExtras;
}

export interface ShopSummary {
  id: string;
  name: string | null;
  venue_type: string | null;
  specialty_coffee: boolean | null;
  district: string | null;
  neighborhood: string | null;
  rating: {
    average: number | null;
    review_count: number | null;
  };
  amenities: string[];
  location: {
    latitude: number | null;
    longitude: number | null;
  };
  image_url: string | null;
  distance_km?: number;
}

export interface SimilarVenueSummary {
  id: string;
  name: string | null;
  venue_type: string | null;
  specialty_coffee: boolean | null;
  district: string | null;
  neighborhood: string | null;
  rating: {
    average: number | null;
    review_count: number | null;
  };
  image_url: string | null;
}

export interface PublicVenueDetail {
  id: string;
  identity: VenueIdentity;
  location: VenueLocation;
  contact: VenueContact;
  rating: VenueRating;
  coffee_profile: VenueCoffeeProfile;
  amenities: string[];
  opening_hours: Record<string, string>;
  customer_insights: VenueCustomerInsights;
  geographic_context: PublicGeographicContext;
  classification: PublicClassification;
  source: PublicSource;
  images: string[];
}

export interface DatasetMeta {
  dataset_name: string;
  source: string | null;
  total_records: number;
  eligible_records: number;
  last_extracted_at: string | null;
  dataset_version: string;
}

export interface DatasetInsights {
  total_venues: number;
  specialty_coffee_venues: number;
  venue_type_distribution: Record<string, number>;
  district_distribution: Record<string, number>;
  neighborhood_distribution: Record<string, number>;
  amenity_distribution: Record<string, number>;
  rating_summary: {
    rated_venues: number;
    unrated_venues: number;
    average_rating: number | null;
    total_reviews: number;
    rating_distribution: Record<string, number>;
  };
  geographic_summary: {
    venues_with_coordinates: number;
    venues_without_coordinates: number;
  };
}
