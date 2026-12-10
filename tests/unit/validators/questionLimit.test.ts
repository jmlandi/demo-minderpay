/**
 * What it is: tests of the question limit, the same 280 characters in the API schemas and the web form (decision 47).
 * Why it exists: the limit was 500 in two validators while the decision said 280.
 * Used by: the test runner.
 */
import { describe, expect, it } from 'vitest';
import { balanceSummarySchema, statementChatSchema } from '../../../src/validators/agent.validators.ts';
import { chatFormSchema } from '../../../src/validators/web.validators.ts';
import { MAX_QUESTION_LENGTH } from '../../../src/validators/limits.ts';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';

describe('question limit', () => {
  it('is 280 characters', () => {
    expect(MAX_QUESTION_LENGTH).toBe(280);
  });

  it('accepts 280 characters and refuses 281 in every schema that takes a question', () => {
    const at = 'a'.repeat(280);
    const over = 'a'.repeat(281);
    expect(balanceSummarySchema.safeParse({ accountId: ACCOUNT_ID, question: at }).success).toBe(true);
    expect(balanceSummarySchema.safeParse({ accountId: ACCOUNT_ID, question: over }).success).toBe(false);
    expect(statementChatSchema.safeParse({ accountId: ACCOUNT_ID, question: at }).success).toBe(true);
    expect(statementChatSchema.safeParse({ accountId: ACCOUNT_ID, question: over }).success).toBe(false);
    expect(chatFormSchema.safeParse({ question: at }).success).toBe(true);
    expect(chatFormSchema.safeParse({ question: over }).success).toBe(false);
  });
});
