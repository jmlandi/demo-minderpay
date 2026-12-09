/**
 * What it is: functions that build the standard "envelope" of the API's JSON responses.
 * Why it exists: every response has the same shape — `{ data }` or `{ data, meta }` — without repetition.
 * Used by: all API controllers.
 */
import type { Context } from 'hono';
import type { Page, PageRequest } from '../../repositories/interfaces/Pagination.ts';

const HTTP_OK = 200;
const HTTP_CREATED = 201;

/** Success response with a single item: `{ "data": ... }`. */
export function sendData(c: Context, data: unknown, status: typeof HTTP_OK | typeof HTTP_CREATED = HTTP_OK) {
  return c.json({ data }, status);
}

/** Creation response (HTTP 201). */
export function sendCreated(c: Context, data: unknown) {
  return sendData(c, data, HTTP_CREATED);
}

/** Paginated list response: `{ "data": [...], "meta": { page, limit, total } }`. */
export function sendPage<T>(c: Context, page: Page<T>, request: PageRequest) {
  return c.json({ data: page.items, meta: { page: request.page, limit: request.limit, total: page.total } }, HTTP_OK);
}
