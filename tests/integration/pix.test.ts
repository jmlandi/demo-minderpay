/**
 * What it is: integration tests of Pix keys and transfers (HTTP → in-memory SQLite).
 */
import { describe, expect, it } from 'vitest';
import { OTHER_VALID_CPF, personInput, VALID_CNPJ } from '../fixtures.ts';
import { createCustomerWithAccount, createTestApp } from './testApp.ts';

async function setup() {
  const testApp = createTestApp();
  const { request } = testApp;
  const payerId = await createCustomerWithAccount(request, personInput({ document: OTHER_VALID_CPF }));
  const merchantId = await createCustomerWithAccount(
    request,
    personInput({ type: 'PJ', name: 'Loja', document: VALID_CNPJ }),
  );
  await request('POST', `/api/accounts/${payerId}/deposits`, { amountCents: 10_000 }, 'deposit-key-1');
  await request('POST', `/api/accounts/${merchantId}/pix-keys`, { keyType: 'CNPJ', keyValue: VALID_CNPJ });
  return { ...testApp, payerId, merchantId };
}

const balanceOf = async (request: ReturnType<typeof createTestApp>['request'], accountId: string) =>
  (await request('GET', `/api/accounts/${accountId}/balance`)).body.data.balanceCents as number;

describe('/api/accounts/:id/pix-keys', () => {
  it('registers, lists and removes keys', async () => {
    const { request, merchantId } = await setup();
    const random = await request('POST', `/api/accounts/${merchantId}/pix-keys`, { keyType: 'RANDOM' });
    expect(random.status).toBe(201);

    const list = await request('GET', `/api/accounts/${merchantId}/pix-keys`);
    expect(list.body.data.map((k: { keyType: string }) => k.keyType)).toEqual(['CNPJ', 'RANDOM']);

    expect((await request('DELETE', `/api/pix-keys/${random.body.data.id}`)).status).toBe(204);
    expect((await request('GET', `/api/accounts/${merchantId}/pix-keys`)).body.data).toHaveLength(1);
  });

  it('409 for an already registered key and 400 without a value', async () => {
    const { request, merchantId } = await setup();
    const duplicated = await request('POST', `/api/accounts/${merchantId}/pix-keys`, {
      keyType: 'CNPJ',
      keyValue: VALID_CNPJ,
    });
    expect(duplicated.status).toBe(409);
    expect((await request('POST', `/api/accounts/${merchantId}/pix-keys`, { keyType: 'EMAIL' })).status).toBe(400);
  });
});

describe('POST /api/pix/transfers', () => {
  const transfer = (fromAccountId: string, amountCents: number) => ({
    fromAccountId,
    pixKey: '11.222.333/0001-81',
    amountCents,
    description: 'Café',
  });

  it('transfers between internal accounts and shows up in both statements', async () => {
    const { request, payerId, merchantId } = await setup();
    const response = await request('POST', '/api/pix/transfers', transfer(payerId, 2500), 'pix-key-0001');
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({ type: 'PIX_OUT', amountCents: 2500, balanceAfterCents: 7500 });

    expect(await balanceOf(request, payerId)).toBe(7500);
    expect(await balanceOf(request, merchantId)).toBe(2500);

    const statement = await request('GET', `/api/accounts/${merchantId}/statement?type=PIX_IN`);
    expect(statement.body.data[0]).toMatchObject({ counterpartyName: 'Ana Teste', amountCents: 2500 });
  });

  it('idempotency: the same key returns the same result without debiting again', async () => {
    const { request, payerId } = await setup();
    const first = await request('POST', '/api/pix/transfers', transfer(payerId, 2500), 'pix-key-0001');
    const second = await request('POST', '/api/pix/transfers', transfer(payerId, 2500), 'pix-key-0001');
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(await balanceOf(request, payerId)).toBe(7500);

    const reused = await request('POST', '/api/pix/transfers', transfer(payerId, 999), 'pix-key-0001');
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('400 without the Idempotency-Key header', async () => {
    const { request, payerId } = await setup();
    const response = await request('POST', '/api/pix/transfers', transfer(payerId, 100));
    expect(response.status).toBe(400);
  });

  it('422 with insufficient balance and no balance changed', async () => {
    const { request, payerId, merchantId } = await setup();
    const response = await request('POST', '/api/pix/transfers', transfer(payerId, 10_001), 'pix-key-0002');
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('INSUFFICIENT_FUNDS');
    expect(await balanceOf(request, payerId)).toBe(10_000);
    expect(await balanceOf(request, merchantId)).toBe(0);
  });
});
