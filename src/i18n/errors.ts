/**
 * What it is: translation of errors into the message shown on the screens.
 * Why it exists: the services throw errors with a Portuguese message (that's what the API returns).
 *   On the screens, the message comes from the chosen language's dictionary, by the error `code`
 *   (and by the `reason`, for ValidationError). Unexpected errors never show details.
 * Used by: errorHandler (error page) and web controllers that show the error in the form itself.
 */
import { HTTPException } from 'hono/http-exception';
import { DomainError, ValidationError } from '../domain/errors.ts';
import type { Messages } from './messages/pt-BR.ts';

/** Friendly message, in the dictionary's language, for any error. */
export function translateError(error: unknown, t: Messages): string {
  if (error instanceof ValidationError) return t.errors.validation[error.reason];
  if (error instanceof DomainError) return t.errors.codes[error.code];
  if (error instanceof HTTPException) return t.forms.invalid;
  return t.errors.unexpected;
}
