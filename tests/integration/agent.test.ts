/**
 * What it is: integration tests of POST /api/agent/balance-summary.
 */
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.ts';
import { createContainer } from '../../src/container.ts';
import { IN_MEMORY, openDatabase } from '../../src/database/connection.ts';
import { runMigrations } from '../../src/database/migrate.ts';
import { FakeTracker } from '../fakes/FakeTracker.ts';
import { personInput } from '../fixtures.ts';
import { createCustomerWithAccount, createTestApp } from './testApp.ts';

describe('POST /api/agent/balance-summary', () => {
  it('returns summary + figures (mock mode, default)', async () => {
    const { request } = createTestApp();
    const accountId = await createCustomerWithAccount(request, personInput());
    await request('POST', `/api/accounts/${accountId}/deposits`, { amountCents: 150_000 }, 'deposit-key-1');

    const response = await request('POST', '/api/agent/balance-summary', { accountId, period: '7d' });
    expect(response.status).toBe(200);
    expect(response.body.data.source).toBe('mock');
    expect(response.body.data.summary).toContain('R$ 1.500,00');
    expect(response.body.data.figures).toMatchObject({ balanceCents: 150_000, inflowCents: 150_000, outflowCents: 0 });
  });

  it('agent without an API key: AGENT_MODE=llm without a key uses the mock and answers normally', async () => {
    const db = openDatabase(IN_MEMORY);
    runMigrations(db);
    const container = createContainer({
      db,
      analytics: new FakeTracker(),
      agent: {
        mode: 'llm',
        anthropic: { apiKey: '', model: 'claude-haiku-5-5' },
        openai: { apiKey: '', model: 'gpt-4.1-mini' },
      },
    });
    const app = createApp(container);
    const customer = container.services.customers.create(personInput());
    const account = container.services.accounts.open(customer.id);

    const response = await app.request('/api/agent/balance-summary', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'localhost:3000' },
      body: JSON.stringify({ accountId: account.id, period: 'month' }),
    });
    const body = (await response.json()) as { data: { source: string; summary: string } };
    expect(response.status).toBe(200);
    expect(body.data.source).toBe('mock');
    expect(body.data.summary).toContain('Seu saldo agora é de R$ 0,00.');
  });

  it('400 for an invalid period and 404 for a nonexistent account', async () => {
    const { request } = createTestApp();
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await request('POST', '/api/agent/balance-summary', { accountId: unknown, period: '1y' })).status).toBe(400);
    expect((await request('POST', '/api/agent/balance-summary', { accountId: unknown, period: '7d' })).status).toBe(404);
  });
});
