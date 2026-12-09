/**
 * What it is: Zod schemas for the account routes.
 * Why it exists: validate the input before it reaches the service.
 * Used by: routes/api.routes.ts.
 */
import { z } from 'zod';
import { paginationQuerySchema } from './common.ts';

export const createAccountSchema = z.object({ customerId: z.uuid() });

/** Via PATCH you can only block/unblock. Closing is via DELETE. */
export const updateAccountSchema = z.object({ status: z.enum(['ACTIVE', 'BLOCKED']) });

export const listAccountsQuerySchema = paginationQuerySchema.extend({
  customerId: z.uuid().optional(),
});

export type CreateAccountBody = z.infer<typeof createAccountSchema>;
export type UpdateAccountBody = z.infer<typeof updateAccountSchema>;
export type ListAccountsQuery = z.infer<typeof listAccountsQuerySchema>;
