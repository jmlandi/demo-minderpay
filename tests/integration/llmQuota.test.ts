/**
 * What it is: integration tests of the daily AI cap wired through createContainer (llm mode only).
 */
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { DailyQuota } from '../../src/agents/DailyQuota.ts';
import type { ILlmClient } from '../../src/agents/ILlmClient.ts';
import { DEFAULT_AGENT_CONFIG, type AgentConfig } from '../../src/agents/createLlmClient.ts';
import { createContainer } from '../../src/container.ts';
import { IN_MEMORY, openDatabase } from '../../src/database/connection.ts';
import { runMigrations } from '../../src/database/migrate.ts';
import { FakeTracker } from '../fakes/FakeTracker.ts';
import { personInput } from '../fixtures.ts';

const NOON = () => new Date('2026-12-10T15:00:00Z');
const LLM_CONFIG: AgentConfig = { ...DEFAULT_AGENT_CONFIG, mode: 'llm' };
const MOCK_CONFIG: AgentConfig = { ...DEFAULT_AGENT_CONFIG, mode: 'mock' };

function build(agent: AgentConfig, quota: DailyQuota) {
  const db = openDatabase(IN_MEMORY);
  runMigrations(db);
  const llm = { source: 'llm', summarize: vi.fn(async () => 'Saldo estável, sem mudanças.') } as ILlmClient & {
    summarize: ReturnType<typeof vi.fn>;
  };
  const container = createContainer({
    db,
    analytics: new FakeTracker(),
    agent,
    llmClient: llm,
    llmQuota: quota,
  });
  const app = createApp(container);
  async function request(method: string, path: string, body?: unknown, idempotencyKey?: string) {
    const headers: Record<string, string> = { host: 'localhost:3000' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
    const response = await app.request(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  return { llm, request };
}

async function accountWithDeposit(request: ReturnType<typeof build>['request']): Promise<string> {
  const customer = await request('POST', '/api/customers', personInput());
  const account = await request('POST', '/api/accounts', { customerId: customer.body.data.id });
  const accountId = account.body.data.id as string;
  await request('POST', `/api/accounts/${accountId}/deposits`, { amountCents: 10_000 }, 'deposit-quota-1');
  return accountId;
}

describe('daily AI cap in the container', () => {
  it('llm mode: the first call uses the LLM and the one over the limit falls back to the mock', async () => {
    const quota = new DailyQuota(1, NOON);
    const { llm, request } = build(LLM_CONFIG, quota);
    const accountId = await accountWithDeposit(request);

    const first = await request('POST', '/api/agent/balance-summary', { accountId, period: '7d' });
    const second = await request('POST', '/api/agent/balance-summary', { accountId, period: '7d' });

    expect(first.body.data.source).toBe('llm');
    expect(second.status).toBe(200);
    expect(second.body.data.source).toBe('mock');
    expect(llm.summarize).toHaveBeenCalledTimes(1);
    expect(quota.usage()).toEqual({ used: 1, limit: 1 });
  });

  it('mock mode: the cap is not applied and the quota is never spent', async () => {
    const quota = new DailyQuota(1, NOON);
    const { request } = build(MOCK_CONFIG, quota);
    const accountId = await accountWithDeposit(request);

    await request('POST', '/api/agent/balance-summary', { accountId, period: '7d' });
    await request('POST', '/api/agent/balance-summary', { accountId, period: '7d' });

    expect(quota.usage()).toEqual({ used: 0, limit: 1 });
  });
});
