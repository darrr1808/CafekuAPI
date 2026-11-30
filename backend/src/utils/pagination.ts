import type { PaginatedResponse } from "../types/api.js";

export function paginate<T>(
  items: readonly T[],
  page: number,
  limit: number
): PaginatedResponse<T> {
  const total = items.length;
  const total_pages = total === 0 ? 0 : Math.ceil(total / limit);
  const offset = (page - 1) * limit;
  const data = offset >= total ? [] : items.slice(offset, offset + limit);

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      total_pages
    }
  };
}
