/**
 * What it is: integration tests of the /api/cards routes (HTTP → in-memory SQLite).
 */
import { describe, expect, it } from 'vitest';
import { personInput } from '../fixtures.ts';
import { createCustomerWithAccount, createTestApp } from './testApp.ts';

async function setup() {
  const testApp = createTestApp();
  const accountId = await createCustomerWithAccount(testApp.request, personInput());
  await testApp.request('POST', `/api/accounts/${accountId}/deposits`, { amountCents: 5000 }, 'deposit-key-1');
  return { ...testApp, accountId };
}

describe('/api/cards', () => {
  it('issues, lists, blocks, unblocks and cancels', async () => {
    const { request, accountId } = await setup();
    const created = await request('POST', '/api/cards', { accountId, kind: 'DEBIT' });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ kind: 'DEBIT', isVirtual: true, holderName: 'ANA TESTE', limitCents: null });
    expect(created.body.data.last4).toMatch(/^\d{4}$/);
    const id = created.body.data.id;

    expect((await request('GET', `/api/cards?accountId=${accountId}`)).body.meta.total).toBe(1);
    expect((await request('PATCH', `/api/cards/${id}`, { status: 'BLOCKED' })).body.data.status).toBe('BLOCKED');
    expect((await request('PATCH', `/api/cards/${id}`, { status: 'ACTIVE' })).body.data.status).toBe('ACTIVE');
    expect((await request('DELETE', `/api/cards/${id}`)).body.data.status).toBe('CANCELED');
    expect((await request('PATCH', `/api/cards/${id}`, { status: 'ACTIVE' })).status).toBe(422);
  });

  it('400 for credit without a limit', async () => {
    const { request, accountId } = await setup();
    expect((await request('POST', '/api/cards', { accountId, kind: 'CREDIT' })).status).toBe(400);
  });

  it('a debit purchase debits the account and is idempotent', async () => {
    const { request, accountId } = await setup();
    const card = await request('POST', '/api/cards', { accountId, kind: 'DEBIT' });
    const body = { amountCents: 1500, merchantName: 'Mercado', category: 'FOOD' };
    const first = await request('POST', `/api/cards/${card.body.data.id}/purchases`, body, 'purchase-key-1');
    const second = await request('POST', `/api/cards/${card.body.data.id}/purchases`, body, 'purchase-key-1');
    expect(first.status).toBe(201);
    expect(second.body.data.id).toBe(first.body.data.id);
    expect((await request('GET', `/api/accounts/${accountId}/balance`)).body.data.balanceCents).toBe(3500);

    const statement = await request('GET', `/api/accounts/${accountId}/statement?type=CARD_PURCHASE`);
    expect(statement.body.data[0]).toMatchObject({ category: 'FOOD', counterpartyName: 'Mercado' });
  });

  it('a credit purchase uses the limit and 422 when it goes over', async () => {
    const { request, accountId } = await setup();
    const card = await request('POST', '/api/cards', { accountId, kind: 'CREDIT', limitCents: 10_000 });
    const id = card.body.data.id;
    const purchase = { amountCents: 8000, merchantName: 'Loja', installments: 4 };
    expect((await request('POST', `/api/cards/${id}/purchases`, purchase, 'purchase-key-1')).status).toBe(201);
    expect((await request('GET', `/api/cards/${id}`)).body.data.availableLimitCents).toBe(2000);
    expect((await request('GET', `/api/accounts/${accountId}/balance`)).body.data.balanceCents).toBe(5000);

    const tooMuch = await request('POST', `/api/cards/${id}/purchases`, { ...purchase, amountCents: 2001 }, 'purchase-key-2');
    expect(tooMuch.status).toBe(422);
    expect(tooMuch.body.error.code).toBe('CREDIT_LIMIT_EXCEEDED');
    expect((await request('GET', `/api/cards/${id}/purchases`)).body.data).toHaveLength(1);
  });

  it("the database doesn't even have a column for the full number or CVV", async () => {
    const { db } = await setup();
    const columns = (db.prepare('PRAGMA table_info(cards)').all() as { name: string }[]).map((c) => c.name);
    expect(columns).not.toContain('number');
    expect(columns).not.toContain('cvv');
  });
});
