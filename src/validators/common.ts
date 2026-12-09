/**
 * What it is: Zod schemas reused by several resources (pagination, id in the URL).
 * Why it exists: avoid repeating the same validation rule in every file.
 * Used by: the other files in validators/.
 */
import { z } from 'zod';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

/** `?page=2&limit=10` — numbers arrive as text in the URL, hence the `coerce`. */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

/** `:id` in the routes is always a UUID. */
export const idParamSchema = z.object({ id: z.uuid() });

const MIN_IDEMPOTENCY_KEY_LENGTH = 8;
const MAX_IDEMPOTENCY_KEY_LENGTH = 100;
/** Cap on a single amount per operation in the demo: R$ 1.000.000,00 (avoids absurd numbers). */
const MAX_AMOUNT_CENTS = 100_000_000;

/**
 * `Idempotency-Key` header, required on every POST that moves money.
 * Hono gives header names in lowercase. Learn more: https://docs.stripe.com/api/idempotent_requests
 */
export const idempotencyHeaderSchema = z.object({
  'idempotency-key': z.string().trim().min(MIN_IDEMPOTENCY_KEY_LENGTH).max(MAX_IDEMPOTENCY_KEY_LENGTH),
});

/** Amount in cents: positive integer (R$ 12,34 = 1234). */
export const amountCentsSchema = z.int().positive().max(MAX_AMOUNT_CENTS);

/** Short text shown in the statement. */
export const descriptionSchema = z.string().trim().min(1).max(140);
