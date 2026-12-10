/**
 * What it is: tests of BalanceSummaryAgent and MockLlmClient — fallback, timeout, sentence limit and analytics.
 */
import { describe, expect, it } from 'vitest';
import { BalanceSummaryAgent, limitSentences } from '../../../src/agents/BalanceSummaryAgent.ts';
import type { ILlmClient } from '../../../src/agents/ILlmClient.ts';
import { MockLlmClient } from '../../../src/agents/MockLlmClient.ts';
import { NotFoundError } from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

const SHORT_TIMEOUT_MS = 20;

function setup(llm: ILlmClient = new MockLlmClient(), timeoutMs?: number) {
  const world = createFakeWorld();
  world.services.ledger.deposit(world.personAccount.id, Money.fromCents(123_456), 'Salário', 'deposit-key-1');
  const agent = new BalanceSummaryAgent(world.services.insights, llm, new MockLlmClient(), world.tracker, timeoutMs);
  return { ...world, agent };
}

const failingLlm: ILlmClient = {
  source: 'llm',
  summarize: async () => {
    throw new Error('API fora do ar');
  },
};

describe('BalanceSummaryAgent', () => {
  it('mock mode: summary in PT-BR with formatted amounts and numbers in figures', async () => {
    const { agent, personAccount } = setup();
    const result = await agent.summarize({ accountId: personAccount.id, period: '7d' });
    expect(result.source).toBe('mock');
    expect(result.summary).toContain('R$ 1.234,56');
    expect(result.summary).toContain('Nos últimos 7 dias');
    expect(result.figures.balanceCents).toBe(123_456);
  });

  it('LLM with an error: falls back to the mock and keeps the same numbers', async () => {
    const { agent, personAccount } = setup(failingLlm);
    const result = await agent.summarize({ accountId: personAccount.id, period: '30d' });
    expect(result.source).toBe('mock');
    expect(result.figures.inflowCents).toBe(123_456);
  });

  it('slow LLM: misses the deadline and falls back to the mock', async () => {
    const slowLlm: ILlmClient = {
      source: 'llm',
      summarize: () => new Promise((resolve) => setTimeout(() => resolve('tarde demais.'), 1_000)),
    };
    const { agent, personAccount } = setup(slowLlm, SHORT_TIMEOUT_MS);
    expect((await agent.summarize({ accountId: personAccount.id, period: '7d' })).source).toBe('mock');
  });

  it('LLM text is limited to 4 sentences', async () => {
    const chattyLlm: ILlmClient = {
      source: 'llm',
      summarize: async () => 'Saldo de R$ 1.234,56. Dois. Três! Quatro? Cinco. Seis.',
    };
    const { agent, personAccount } = setup(chattyLlm);
    const result = await agent.summarize({ accountId: personAccount.id, period: '7d' });
    expect(result).toMatchObject({ source: 'llm', summary: 'Saldo de R$ 1.234,56. Dois. Três! Quatro?' });
  });

  it('the mock also respects the 4-sentence limit and points out pending charges', async () => {
    const { agent, merchantAccount, services } = setup();
    services.charges.create(merchantAccount.id, { amountCents: 5_000, method: 'PIX', installments: 1, description: 'X' });
    const result = await agent.summarize({ accountId: merchantAccount.id, period: 'month' });
    expect(result.summary.split(/(?<=[.!?])\s+/)).toHaveLength(4);
    expect(result.summary).toContain('1 cobrança pendente');
  });

  it('fires agent_summary_requested without personal data and without the question', async () => {
    const { agent, personAccount, tracker } = setup();
    tracker.events.length = 0; // ignores the setup's deposit_made
    await agent.summarize({ accountId: personAccount.id, period: '7d', question: 'Meu CPF é 529.982.247-25?' });
    expect(tracker.events).toEqual([
      {
        event: 'agent_summary_requested',
        properties: { accountId: personAccount.id, period: '7d', source: 'mock', hasQuestion: true },
      },
    ]);
  });

  it("nonexistent account is NotFoundError (doesn't call the LLM)", async () => {
    const { agent } = setup(failingLlm);
    await expect(agent.summarize({ accountId: 'nao-existe', period: '7d' })).rejects.toThrow(NotFoundError);
  });
});

describe('limitSentences', () => {
  it("doesn't break amounts with a thousands separator", () => {
    expect(limitSentences('Você tem R$ 10.500,00 hoje.  Segunda frase.', 1)).toBe('Você tem R$ 10.500,00 hoje.');
  });
});

describe('BalanceSummaryAgent in English', () => {
  it('the mock writes in English, with "R$1,234.56", and the numbers stay the same', async () => {
    const { agent, personAccount } = setup();
    const result = await agent.summarize({ accountId: personAccount.id, period: '7d', locale: 'en' });
    expect(result.summary).toContain('Your balance is now R$1,234.56.');
    expect(result.summary).toContain('In the last 7 days, R$1,234.56 came in and R$0.00 went out.');
    expect(result.summary.split(/(?<=[.!?])\s+/)).toHaveLength(4);
    expect(result.figures.balanceCents).toBe(123_456);
  });
});
