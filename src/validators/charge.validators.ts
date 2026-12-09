/**
 * What it is: Zod schemas for the charge routes.
 * Why it exists: validate the input before it reaches ChargeService.
 *   The "only credit/link can be split" rule is also in the Charge entity (the domain is the source of truth).
 * Used by: routes/api.routes.ts and the "Charge" screen.
 */
import { z } from 'zod';
import { CHARGE_METHODS, CHARGE_STATUSES, MAX_INSTALLMENTS, MIN_INSTALLMENTS } from '../domain/enums.ts';
import { amountCentsSchema, descriptionSchema, paginationQuerySchema } from './common.ts';

const installmentsSchema = z.coerce.number().int().min(MIN_INSTALLMENTS).max(MAX_INSTALLMENTS);

export const createChargeSchema = z.object({
  accountId: z.uuid(),
  amountCents: amountCentsSchema,
  method: z.enum(CHARGE_METHODS),
  installments: installmentsSchema.default(MIN_INSTALLMENTS),
  description: descriptionSchema.default('Venda'),
});

export const updateChargeSchema = z
  .object({
    amountCents: amountCentsSchema.optional(),
    method: z.enum(CHARGE_METHODS).optional(),
    installments: installmentsSchema.optional(),
    description: descriptionSchema.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo.' });

export const listChargesQuerySchema = paginationQuerySchema.extend({
  accountId: z.uuid().optional(),
  status: z.enum(CHARGE_STATUSES).optional(),
});

export type CreateChargeBody = z.infer<typeof createChargeSchema>;
export type UpdateChargeBody = z.infer<typeof updateChargeSchema>;
export type ListChargesQuery = z.infer<typeof listChargesQuerySchema>;
