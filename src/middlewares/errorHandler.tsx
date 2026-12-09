/**
 * What it is: errors → HTTP response translator.
 *   - In the API (/api/...): JSON in the format `{ error: { code, message, details? } }`.
 *   - On screens: a friendly error page, with the same HTTP status and the message in the chosen language
 *     (translated by the error code; the API keeps the message in Portuguese).
 * Why it exists: services throw domain errors without knowing about HTTP; this is the only place that
 *   decides the status (400, 404, 409, 422, 500). That way no controller needs a try/catch.
 * Used by: app.ts (`app.onError` and `app.notFound`).
 */
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  BusinessRuleError,
  ConflictError,
  DomainError,
  NotFoundError,
  ValidationError,
} from '../domain/errors.ts';
import { translateError } from '../i18n/errors.ts';
import { ErrorPage } from '../views/pages/ErrorPage.tsx';
import { i18nOf } from './locale.ts';

const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_UNPROCESSABLE = 422;
const HTTP_INTERNAL_ERROR = 500;
const API_PREFIX = '/api';

interface ErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

/** Picks the HTTP status according to the domain error type (also used by the screens). */
export function statusFor(error: DomainError): ContentfulStatusCode {
  if (error instanceof ValidationError) return HTTP_BAD_REQUEST;
  if (error instanceof NotFoundError) return HTTP_NOT_FOUND;
  if (error instanceof ConflictError) return HTTP_CONFLICT;
  if (error instanceof BusinessRuleError) return HTTP_UNPROCESSABLE;
  return HTTP_UNPROCESSABLE;
}

/** Turns any error into status + body. Unexpected errors don't expose details. */
function describe(error: Error): { status: ContentfulStatusCode; body: ErrorBody } {
  if (error instanceof DomainError) {
    const body = { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) };
    return { status: statusFor(error), body };
  }
  if (error instanceof HTTPException) {
    return { status: error.status, body: { code: 'HTTP_ERROR', message: error.message } };
  }
  console.error(error);
  return { status: HTTP_INTERNAL_ERROR, body: { code: 'INTERNAL_ERROR', message: 'Erro inesperado.' } };
}

/** Error page for the screens, with the message already in the chosen language. */
function renderErrorPage(c: Context, status: ContentfulStatusCode, message: string) {
  c.status(status);
  return c.render(<ErrorPage status={status} message={message} />, { title: i18nOf(c).t.errors.title });
}

/** Handler registered with `app.onError`: JSON in the API, translated page on screens. */
export function errorHandler(error: Error, c: Context) {
  const { status, body } = describe(error);
  if (c.req.path.startsWith(API_PREFIX)) return c.json({ error: body }, status);
  return renderErrorPage(c, status, translateError(error, i18nOf(c).t));
}

/** Handler registered with `app.notFound`. */
export function notFoundHandler(c: Context) {
  if (c.req.path.startsWith(API_PREFIX)) {
    return c.json({ error: { code: 'NOT_FOUND', message: 'Página ou rota não encontrada.' } }, HTTP_NOT_FOUND);
  }
  return renderErrorPage(c, HTTP_NOT_FOUND, i18nOf(c).t.errors.pageNotFound);
}
