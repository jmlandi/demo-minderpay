/**
 * What it is: pagination types shared by all repositories.
 * Why it exists: big lists come "in pages"; the format is the same across the app.
 * Used by: repository interfaces, services and controllers.
 */

/** Which page the client asked for (starts at 1) and how many items per page. */
export interface PageRequest {
  page: number;
  limit: number;
}

/** A page of results + the overall total (to calculate how many pages exist). */
export interface Page<T> {
  items: T[];
  total: number;
}

/** Turns page/limit into SQL's "skip N rows" (OFFSET). */
export function offsetOf(request: PageRequest): number {
  return (request.page - 1) * request.limit;
}
