import type { ApiErrorCode } from "../types/api.js";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode;

  constructor(statusCode: number, code: ApiErrorCode, message: string) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function invalidQuery(message: string): AppError {
  return new AppError(400, "INVALID_QUERY", message);
}

export function invalidPagination(message: string): AppError {
  return new AppError(400, "INVALID_PAGINATION", message);
}

export function invalidCoordinates(message: string): AppError {
  return new AppError(400, "INVALID_COORDINATES", message);
}

export function routeNotFound(message = "The requested endpoint does not exist."): AppError {
  return new AppError(404, "ROUTE_NOT_FOUND", message);
}

export function venueNotFound(
  message = "The requested coffee shop could not be found."
): AppError {
  return new AppError(404, "VENUE_NOT_FOUND", message);
}

export function datasetUnavailable(
  message = "The dataset is currently unavailable."
): AppError {
  return new AppError(503, "DATASET_UNAVAILABLE", message);
}
