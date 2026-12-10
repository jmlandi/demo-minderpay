/**
 * What it is: Zod schema for the summary request to the agent.
 * Why it exists: validate the period and limit the free-text question size before it reaches the model.
 * Used by: routes/api.routes.ts and the agent screen.
 */
import { z } from 'zod';
import { SUMMARY_PERIODS } from '../services/BalanceInsightsService.ts';
import { MAX_QUESTION_LENGTH } from './limits.ts';

export const balanceSummarySchema = z.object({
  accountId: z.uuid(),
  period: z.enum(SUMMARY_PERIODS).default('30d'),
  question: z.string().trim().min(1).max(MAX_QUESTION_LENGTH).optional(),
});

export const statementChatSchema = z.object({
  accountId: z.uuid(),
  question: z.string().trim().min(1).max(MAX_QUESTION_LENGTH),
});

export type BalanceSummaryBody = z.infer<typeof balanceSummarySchema>;
export type StatementChatBody = z.infer<typeof statementChatSchema>;
