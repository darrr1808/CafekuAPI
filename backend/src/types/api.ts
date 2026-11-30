export type ApiErrorCode =
  | "INVALID_QUERY"
  | "INVALID_PAGINATION"
  | "INVALID_COORDINATES"
  | "ROUTE_NOT_FOUND"
  | "VENUE_NOT_FOUND"
  | "INTERNAL_SERVER_ERROR"
  | "DATASET_UNAVAILABLE";

export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode;
    message: string;
  };
}

export interface ApiSuccessResponse<T> {
  data: T;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: PaginationMeta;
}

export type SortField = "name" | "rating" | "review_count" | "distance";
export type SortOrder = "asc" | "desc";

export interface BoundingBox {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface RadiusFilter {
  lat: number;
  lng: number;
  radius_km: number;
}

export interface ShopsQuery {
  q?: string;
  venue_type?: string;
  specialty_coffee?: boolean;
  district?: string;
  neighborhood?: string;
  amenities?: string[];
  category?: string;
  min_rating?: number;
  min_reviews?: number;
  has_rating?: boolean;
  has_coordinates?: boolean;
  bbox?: BoundingBox;
  radius?: RadiusFilter;
  sort: SortField;
  order: SortOrder;
  page: number;
  limit: number;
}
