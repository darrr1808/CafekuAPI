import { z } from "zod";
import type { BoundingBox, RadiusFilter, ShopsQuery, SortField, SortOrder } from "../types/api.js";
import {
  invalidCoordinates,
  invalidPagination,
  invalidQuery
} from "../utils/errors.js";
import {
  extractSingleParam,
  strictBooleanSchema,
  strictIntSchema,
  strictNumberSchema
} from "./common.validator.js";

const MAX_QUERY_LENGTH = 200;
const MAX_LIMIT = 100;
const MAX_RADIUS_KM = 200;

const sortFieldSchema = z.enum(["name", "rating", "review_count", "distance"]);
const sortOrderSchema = z.enum(["asc", "desc"]);

function parseSingle(
  rawQuery: Record<string, unknown>,
  key: string,
  errorFactory: (msg: string) => Error
): string | undefined {
  const val = extractSingleParam(rawQuery[key]);
  if (val === null) {
    throw errorFactory(`Parameter '${key}' must be a single string value.`);
  }
  return val;
}

export function validateShopsQuery(rawQuery: Record<string, unknown>): ShopsQuery {
  // 1. Pagination validation
  const rawPage = parseSingle(rawQuery, "page", invalidPagination);
  const rawLimit = parseSingle(rawQuery, "limit", invalidPagination);

  let page = 1;
  if (rawPage !== undefined) {
    const parsed = strictIntSchema.pipe(z.number().int().min(1)).safeParse(rawPage);
    if (!parsed.success) {
      throw invalidPagination("Parameter 'page' must be an integer greater than or equal to 1.");
    }
    page = parsed.data;
  }

  let limit = 20;
  if (rawLimit !== undefined) {
    const parsed = strictIntSchema
      .pipe(z.number().int().min(1).max(MAX_LIMIT))
      .safeParse(rawLimit);
    if (!parsed.success) {
      throw invalidPagination(`Parameter 'limit' must be an integer between 1 and ${MAX_LIMIT}.`);
    }
    limit = parsed.data;
  }

  // 2. Geographic bounding box validation
  const rawNorth = parseSingle(rawQuery, "north", invalidCoordinates);
  const rawSouth = parseSingle(rawQuery, "south", invalidCoordinates);
  const rawEast = parseSingle(rawQuery, "east", invalidCoordinates);
  const rawWest = parseSingle(rawQuery, "west", invalidCoordinates);

  const bboxPresent = [rawNorth, rawSouth, rawEast, rawWest].some((v) => v !== undefined);
  let bbox: BoundingBox | undefined;

  if (bboxPresent) {
    if (
      rawNorth === undefined ||
      rawSouth === undefined ||
      rawEast === undefined ||
      rawWest === undefined
    ) {
      throw invalidCoordinates(
        "Bounding box filtering requires all four parameters: north, south, east, and west."
      );
    }

    const latSchema = strictNumberSchema.pipe(z.number().min(-90).max(90));
    const lngSchema = strictNumberSchema.pipe(z.number().min(-180).max(180));

    const north = latSchema.safeParse(rawNorth);
    const south = latSchema.safeParse(rawSouth);
    const east = lngSchema.safeParse(rawEast);
    const west = lngSchema.safeParse(rawWest);

    if (!north.success || !south.success || !east.success || !west.success) {
      throw invalidCoordinates("Bounding box coordinates must be valid latitude/longitude ranges.");
    }

    if (south.data > north.data) {
      throw invalidCoordinates("Bounding box parameter 'south' must be less than or equal to 'north'.");
    }
    if (west.data > east.data) {
      throw invalidCoordinates("Bounding box parameter 'west' must be less than or equal to 'east'.");
    }

    bbox = {
      north: north.data,
      south: south.data,
      east: east.data,
      west: west.data
    };
  }

  // 3. Geographic radius search validation
  const rawLat = parseSingle(rawQuery, "lat", invalidCoordinates);
  const rawLng = parseSingle(rawQuery, "lng", invalidCoordinates);
  const rawRadius = parseSingle(rawQuery, "radius_km", invalidCoordinates);

  const radiusPresent = [rawLat, rawLng, rawRadius].some((v) => v !== undefined);
  let radius: RadiusFilter | undefined;

  if (radiusPresent) {
    if (rawLat === undefined || rawLng === undefined || rawRadius === undefined) {
      throw invalidCoordinates(
        "Radius search requires all three parameters: lat, lng, and radius_km."
      );
    }

    const lat = strictNumberSchema.pipe(z.number().min(-90).max(90)).safeParse(rawLat);
    const lng = strictNumberSchema.pipe(z.number().min(-180).max(180)).safeParse(rawLng);
    const radiusKm = strictNumberSchema
      .pipe(z.number().gt(0).max(MAX_RADIUS_KM))
      .safeParse(rawRadius);

    if (!lat.success || !lng.success) {
      throw invalidCoordinates("Parameters 'lat' and 'lng' must be valid geographic coordinates.");
    }
    if (!radiusKm.success) {
      throw invalidCoordinates(
        `Parameter 'radius_km' must be a number greater than 0 and at most ${MAX_RADIUS_KM}.`
      );
    }

    radius = {
      lat: lat.data,
      lng: lng.data,
      radius_km: radiusKm.data
    };
  }

  // 4. Search & string filters
  const rawQ = parseSingle(rawQuery, "q", invalidQuery);
  let q: string | undefined;
  if (rawQ !== undefined) {
    if (rawQ.length > MAX_QUERY_LENGTH) {
      throw invalidQuery(`Parameter 'q' must be at most ${MAX_QUERY_LENGTH} characters.`);
    }
    const trimmed = rawQ.trim();
    if (trimmed.length > 0) {
      q = trimmed;
    }
  }

  const venue_type = parseSingle(rawQuery, "venue_type", invalidQuery)?.trim() || undefined;
  const district = parseSingle(rawQuery, "district", invalidQuery)?.trim() || undefined;
  const neighborhood = parseSingle(rawQuery, "neighborhood", invalidQuery)?.trim() || undefined;
  const category = parseSingle(rawQuery, "category", invalidQuery)?.trim() || undefined;

  const rawAmenities = parseSingle(rawQuery, "amenities", invalidQuery);
  let amenities: string[] | undefined;
  if (rawAmenities !== undefined) {
    const parsedAmenities = rawAmenities
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (rawAmenities.trim().length > 0 && parsedAmenities.length === 0) {
      throw invalidQuery("Parameter 'amenities' must contain valid comma-separated values.");
    }
    if (parsedAmenities.length > 0) {
      amenities = parsedAmenities;
    }
  }

  // 5. Boolean & numeric filters
  const rawSpecialty = parseSingle(rawQuery, "specialty_coffee", invalidQuery);
  let specialty_coffee: boolean | undefined;
  if (rawSpecialty !== undefined) {
    const parsed = strictBooleanSchema.safeParse(rawSpecialty);
    if (!parsed.success) {
      throw invalidQuery("Parameter 'specialty_coffee' must be 'true' or 'false'.");
    }
    specialty_coffee = parsed.data;
  }

  const rawHasRating = parseSingle(rawQuery, "has_rating", invalidQuery);
  let has_rating: boolean | undefined;
  if (rawHasRating !== undefined) {
    const parsed = strictBooleanSchema.safeParse(rawHasRating);
    if (!parsed.success) {
      throw invalidQuery("Parameter 'has_rating' must be 'true' or 'false'.");
    }
    has_rating = parsed.data;
  }

  const rawHasCoords = parseSingle(rawQuery, "has_coordinates", invalidQuery);
  let has_coordinates: boolean | undefined;
  if (rawHasCoords !== undefined) {
    const parsed = strictBooleanSchema.safeParse(rawHasCoords);
    if (!parsed.success) {
      throw invalidQuery("Parameter 'has_coordinates' must be 'true' or 'false'.");
    }
    has_coordinates = parsed.data;
  }

  const rawMinRating = parseSingle(rawQuery, "min_rating", invalidQuery);
  let min_rating: number | undefined;
  if (rawMinRating !== undefined) {
    const parsed = strictNumberSchema.pipe(z.number().min(0).max(5)).safeParse(rawMinRating);
    if (!parsed.success) {
      throw invalidQuery("Parameter 'min_rating' must be a number between 0 and 5.");
    }
    min_rating = parsed.data;
  }

  const rawMinReviews = parseSingle(rawQuery, "min_reviews", invalidQuery);
  let min_reviews: number | undefined;
  if (rawMinReviews !== undefined) {
    const parsed = strictIntSchema.pipe(z.number().int().min(0)).safeParse(rawMinReviews);
    if (!parsed.success) {
      throw invalidQuery("Parameter 'min_reviews' must be a non-negative integer.");
    }
    min_reviews = parsed.data;
  }

  // 6. Sorting validation
  const rawSort = parseSingle(rawQuery, "sort", invalidQuery);
  let sort: SortField = "name";
  if (rawSort !== undefined) {
    const parsed = sortFieldSchema.safeParse(rawSort.trim().toLowerCase());
    if (!parsed.success) {
      throw invalidQuery("Parameter 'sort' must be one of: name, rating, review_count, distance.");
    }
    sort = parsed.data;
  }

  if (sort === "distance" && !radius) {
    throw invalidQuery("Sorting by 'distance' requires lat, lng, and radius_km parameters.");
  }

  const rawOrder = parseSingle(rawQuery, "order", invalidQuery);
  let order: SortOrder = "asc";
  if (rawOrder !== undefined) {
    const parsed = sortOrderSchema.safeParse(rawOrder.trim().toLowerCase());
    if (!parsed.success) {
      throw invalidQuery("Parameter 'order' must be 'asc' or 'desc'.");
    }
    order = parsed.data;
  }

  return {
    q,
    venue_type,
    specialty_coffee,
    district,
    neighborhood,
    amenities,
    category,
    min_rating,
    min_reviews,
    has_rating,
    has_coordinates,
    bbox,
    radius,
    sort,
    order,
    page,
    limit
  };
}
