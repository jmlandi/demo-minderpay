/**
 * What it is: shortcut to validate a route's input with Zod and respond with errors in the standard format.
 * Why it exists: Hono's `zValidator` responds with errors in its own format; here we turn the
 *   failure into a ValidationError so the errorHandler always returns `{ error: { code, message, details } }`.
 *   Docs: https://zod.dev · https://github.com/honojs/middleware/tree/main/packages/zod-validator
 * Used by: routes/api.routes.ts (and the web routes for forms).
 */
import { zValidator } from '@hono/zod-validator';
import type { ValidationTargets } from 'hono';
import { z } from 'zod';
import { ValidationError } from '../domain/errors.ts';

// Zod error messages in Brazilian Portuguese. https://zod.dev/error-customization#internationalization
z.config(z.locales.ptBR());

/**
 * Validates `target` (json, query, param, form...) with the schema. If it fails, throws ValidationError (HTTP 400)
 * with the list of problematic fields. If it passes, the controller reads the already-typed data with `c.req.valid(...)`.
 */
export function validate<Schema extends z.ZodType, Target extends keyof ValidationTargets>(
  target: Target,
  schema: Schema,
) {
  return zValidator(target, schema, (result) => {
    if (result.success) return;
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    throw new ValidationError('INVALID_INPUT', 'Dados de entrada inválidos.', details);
  });
}
