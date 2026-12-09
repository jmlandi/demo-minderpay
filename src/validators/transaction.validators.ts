/**
 * What it is: Zod schemas for the statement, transactions and deposit.
 * Why it exists: validate filters and bodies before they reach the services.
 * Used by: routes/api.routes.ts.
 */
import { z } from 'zod';
import { TRANSACTION_CATEGORIES, TRANSACTION_DIRECTIONS, TRANSACTION_TYPES } from '../domain/enums.ts';
import { amountCentsSchema, descriptionSchema, paginationQuerySchema } from './common.ts';

/** Statement filters: `?from=2026-11-01&to=2026-11-30&type=PIX_OUT&category=FOOD&direction=DEBIT`. */
export const statementQuerySchema = paginationQuerySchema.extend({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  type: z.enum(TRANSACTION_TYPES).optional(),
  category: z.enum(TRANSACTION_CATEGORIES).optional(),
  direction: z.enum(TRANSACTION_DIRECTIONS).optional(),
});

/** Same list, but with an optional account filter (GET /transactions). */
export const listTransactionsQuerySchema = statementQuerySchema.extend({ accountId: z.uuid().optional() });

export const depositSchema = z.object({
  amountCents: amountCentsSchema,
  // Optional: the entry kind (DEPOSIT) already says what it is; the description is just a free-text detail.
  description: descriptionSchema.default(''),
});

export type StatementQueryInput = z.infer<typeof statementQuerySchema>;
export type ListTransactionsQueryInput = z.infer<typeof listTransactionsQuerySchema>;
export type DepositBody = z.infer<typeof depositSchema>;
