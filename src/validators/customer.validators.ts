/**
 * What it is: Zod schemas for the customer routes.
 * Why it exists: one schema = input validation + TypeScript type, without writing it twice.
 * Used by: routes/api.routes.ts.
 */
import { z } from 'zod';
import { CUSTOMER_TYPES } from '../domain/enums.ts';

const MIN_PHONE_DIGITS = 10; // area code + landline number
const MAX_PHONE_DIGITS = 13; // +55 + area code + mobile

/** Phone: accepts "(11) 98888-7777" and stores digits only. */
const phoneSchema = z
  .string()
  .transform((value) => value.replace(/\D/g, ''))
  .pipe(z.string().min(MIN_PHONE_DIGITS).max(MAX_PHONE_DIGITS));

export const createCustomerSchema = z.object({
  type: z.enum(CUSTOMER_TYPES),
  name: z.string().trim().min(2).max(120),
  // Check-digit validation lives in the Document Value Object (domain rule).
  document: z.string().min(11).max(18),
  email: z.email(),
  phone: phoneSchema,
});

export const updateCustomerSchema = createCustomerSchema
  .pick({ name: true, email: true, phone: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'Informe ao menos um campo.' });

export type CreateCustomerBody = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerBody = z.infer<typeof updateCustomerSchema>;
