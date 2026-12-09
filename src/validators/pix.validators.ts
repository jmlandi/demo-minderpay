/**
 * What it is: Zod schemas for Pix keys and transfers.
 * Why it exists: validate the input format; the Pix rules (ownership, uniqueness) live in the services.
 * Used by: routes/api.routes.ts and the Pix screen.
 */
import { z } from 'zod';
import { PIX_KEY_TYPES } from '../domain/enums.ts';
import { amountCentsSchema, descriptionSchema } from './common.ts';

const MAX_KEY_LENGTH = 77; // longest key accepted by the Central Bank (email)

export const registerPixKeySchema = z
  .object({
    keyType: z.enum(PIX_KEY_TYPES),
    keyValue: z.string().trim().min(1).max(MAX_KEY_LENGTH).optional(),
  })
  .refine((body) => body.keyType === 'RANDOM' || body.keyValue !== undefined, {
    message: 'Informe o valor da chave (exceto para chave aleatória).',
    path: ['keyValue'],
  });

export const pixTransferSchema = z.object({
  fromAccountId: z.uuid(),
  pixKey: z.string().trim().min(1).max(MAX_KEY_LENGTH),
  amountCents: amountCentsSchema,
  description: descriptionSchema.default('Pix'),
});

export type RegisterPixKeyBody = z.infer<typeof registerPixKeySchema>;
export type PixTransferBody = z.infer<typeof pixTransferSchema>;
