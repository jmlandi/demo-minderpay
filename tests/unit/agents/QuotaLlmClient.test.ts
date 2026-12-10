/**
 * What it is: tests of QuotaLlmClient and QuotaChatLlmClient — the daily cap wraps the AI clients and the agents fall back to the mock when it is spent.
 */
import { describe, expect, it, vi } from 'vitest';
import { BalanceSummaryAgent } from '../../../src/agents/BalanceSummaryAgent.ts';
import type { IChatLlmClient } from '../../../src/agents/IChatLlmClient.ts';
import type { ILlmClient } from '../../../src/agents/ILlmClient.ts';
import { DailyQuota, QuotaExceededError } from '../../../src/agents/DailyQuota.ts';
import { MockLlmClient } from '../../../src/agents/MockLlmClient.ts';
import { QuotaChatLlmClient, QuotaLlmClient } from '../../../src/agents/QuotaLlmClient.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

const NOON = () => new Date('2026-12-10T15:00:00Z');

function innerSummary(): ILlmClient & { summarize: ReturnType<typeof vi.fn> } {
  return {
    source: 'llm',
    summarize: vi.fn(async () => 'Saldo estável.'),
  } as ILlmClient & { summarize: ReturnType<typeof vi.fn> };
}

function innerChat(): IChatLlmClient & { reply: ReturnType<typeof vi.fn> } {
  return {
    source: 'llm',
    reply: vi.fn(async () => 'Resposta.'),
  } as IChatLlmClient & { reply: ReturnType<typeof vi.fn> };
}

describe('QuotaLlmClient', () => {
  it('passes the request through and keeps the inner source', async () => {
    const inner = innerSummary();
    const client = new QuotaLlmClient(inner, new DailyQuota(5, NOON));
    const request = { accountId: 'x' } as unknown as Parameters<ILlmClient['summarize']>[0];
    expect(client.source).toBe('llm');
    expect(await client.summarize(request)).toBe('Saldo estável.');
    expect(inner.summarize).toHaveBeenCalledWith(request);
  });

  it('throws QuotaExceededError without calling the inner client once the day is spent', async () => {
    const inner = innerSummary();
    const client = new QuotaLlmClient(inner, new DailyQuota(1, NOON));
    await client.summarize({} as Parameters<ILlmClient['summarize']>[0]);
    await expect(client.summarize({} as Parameters<ILlmClient['summarize']>[0])).rejects.toBeInstanceOf(
      QuotaExceededError,
    );
    expect(inner.summarize).toHaveBeenCalledTimes(1);
  });
});

describe('QuotaChatLlmClient', () => {
  it('passes the request through and counts each reply', async () => {
    const inner = innerChat();
    const quota = new DailyQuota(2, NOON);
    const client = new QuotaChatLlmClient(inner, quota);
    expect(client.source).toBe('llm');
    expect(await client.reply({} as Parameters<IChatLlmClient['reply']>[0])).toBe('Resposta.');
    expect(quota.usage().used).toBe(1);
  });

  it('throws QuotaExceededError without calling the inner client once the day is spent', async () => {
    const inner = innerChat();
    const client = new QuotaChatLlmClient(inner, new DailyQuota(1, NOON));
    await client.reply({} as Parameters<IChatLlmClient['reply']>[0]);
    await expect(client.reply({} as Parameters<IChatLlmClient['reply']>[0])).rejects.toBeInstanceOf(
      QuotaExceededError,
    );
    expect(inner.reply).toHaveBeenCalledTimes(1);
  });
});

describe('BalanceSummaryAgent with the daily cap', () => {
  it('falls back to the mock summary when the day is spent', async () => {
    const world = createFakeWorld();
    world.services.ledger.deposit(world.personAccount.id, Money.fromCents(50_000), 'Salário', 'deposit-key-q');
    const llm = new QuotaLlmClient(innerSummary(), new DailyQuota(1, NOON));
    const agent = new BalanceSummaryAgent(world.services.insights, llm, new MockLlmClient(), world.tracker);

    expect((await agent.summarize({ accountId: world.personAccount.id, period: '7d' })).source).toBe('llm');
    const second = await agent.summarize({ accountId: world.personAccount.id, period: '7d' });
    expect(second.source).toBe('mock');
    expect(second.figures.balanceCents).toBe(50_000);
  });
});
