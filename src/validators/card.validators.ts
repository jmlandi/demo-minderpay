/**
 * What it is: Zod schemas for the card routes.
 * Why it exists: validate the input before it reaches CardService.
 * Used by: routes/api.routes.ts.
 */
import { z } from 'zod';
import {
  CARD_BRANDS,
  CARD_KINDS,
  MAX_INSTALLMENTS,
  MIN_INSTALLMENTS,
  TRANSACTION_CATEGORIES,
} from '../domain/enums.ts';
import { amountCentsSchema, paginationQuerySchema } from './common.ts';

/** Credit limit can be zero ("locked" card), but never negative. */
const limitCentsSchema = z.int().min(0).max(100_000_000);

export const issueCardSchema = z
  .object({
    accountId: z.uuid(),
    kind: z.enum(CARD_KINDS),
    isVirtual: z.boolean().default(true),
    brand: z.enum(CARD_BRANDS).default('MASTERCARD'),
    limitCents: limitCentsSchema.optional(),
  })
  .refine((body) => body.kind === 'DEBIT' || body.limitCents !== undefined, {
    message: 'Cartão de crédito precisa de limite (limitCents).',
    path: ['limitCents'],
  });

export const updateCardSchema = z
  .object({
    status: z.enum(['ACTIVE', 'BLOCKED']).optional(),
    limitCents: limitCentsSchema.optional(),
  })
  .refine((body) => body.status !== undefined || body.limitCents !== undefined, {
    message: 'Informe status e/ou limitCents.',
  });

export const listCardsQuerySchema = paginationQuerySchema.extend({ accountId: z.uuid().optional() });

export const purchaseSchema = z.object({
  amountCents: amountCentsSchema,
  merchantName: z.string().trim().min(1).max(80),
  category: z.enum(TRANSACTION_CATEGORIES).default('SHOPPING'),
  installments: z.int().min(MIN_INSTALLMENTS).max(MAX_INSTALLMENTS).default(MIN_INSTALLMENTS),
});

export type IssueCardBody = z.infer<typeof issueCardSchema>;
export type UpdateCardBody = z.infer<typeof updateCardSchema>;
export type ListCardsQuery = z.infer<typeof listCardsQuerySchema>;
export type PurchaseBody = z.infer<typeof purchaseSchema>;
