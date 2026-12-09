/**
 * What it is: integration tests of the /api/charges routes — fee, net, payment and refund.
 */
import { describe, expect, it } from 'vitest';
import { personInput, VALID_CNPJ } from '../fixtures.ts';
import { createCustomerWithAccount, createTestApp } from './testApp.ts';

async function setup() {
  const testApp = createTestApp();
  const accountId = await createCustomerWithAccount(
    testApp.request,
    personInput({ type: 'PJ', name: 'Café', document: VALID_CNPJ }),
  );
  return { ...testApp, accountId };
}

describe('/api/charges', () => {
  it('creates a charge with fee and net calculated', async () => {
    const { request, accountId } = await setup();
    const created = await request('POST', '/api/charges', {
      accountId,
      amountCents: 25_000,
      method: 'CREDIT',
      installments: 2,
      description: 'Cafeteira',
    });
    expect(created.status).toBe(201);
    // 25.000 × 5,39% = 1.347,5 → 1.348 cents
    expect(created.body.data).toMatchObject({ status: 'PENDING', feeCents: 1348, netAmountCents: 23_652 });
  });

  it('paying creates settlement and fee in the statement; balance = net', async () => {
    const { request, accountId, analytics } = await setup();
    const { body } = await request('POST', '/api/charges', { accountId, amountCents: 10_000, method: 'DEBIT' });
    const paid = await request('POST', `/api/charges/${body.data.id}/pay`, undefined, 'pay-key-0001');
    expect(paid.status).toBe(200);
    expect(paid.body.data.status).toBe('PAID');
    expect(paid.body.data.paidAt).not.toBeNull();

    const statement = await request('GET', `/api/accounts/${accountId}/statement`);
    expect(statement.body.data.map((t: { type: string }) => t.type)).toEqual(['FEE', 'CHARGE_SETTLEMENT']);
    expect((await request('GET', `/api/accounts/${accountId}/balance`)).body.data.balanceCents).toBe(9863);
    expect(analytics.events.map((e) => e.event)).toEqual(['account_created', 'charge_created', 'charge_paid']);
  });

  it("doesn't pay twice (409) and the same key returns the same result", async () => {
    const { request, accountId } = await setup();
    const { body } = await request('POST', '/api/charges', { accountId, amountCents: 10_000, method: 'PIX' });
    await request('POST', `/api/charges/${body.data.id}/pay`, undefined, 'pay-key-0001');
    expect((await request('POST', `/api/charges/${body.data.id}/pay`, undefined, 'pay-key-0001')).status).toBe(200);
    expect((await request('POST', `/api/charges/${body.data.id}/pay`, undefined, 'pay-key-0002')).status).toBe(409);
    expect((await request('GET', `/api/accounts/${accountId}/balance`)).body.data.balanceCents).toBe(10_000);
  });

  it('refund: reverses fee and gross; the statement keeps the history', async () => {
    const { request, accountId } = await setup();
    const { body } = await request('POST', '/api/charges', {
      accountId,
      amountCents: 10_000,
      method: 'PAYMENT_LINK',
      installments: 1,
    });
    await request('POST', `/api/charges/${body.data.id}/pay`, undefined, 'pay-key-0001');
    const refunded = await request('POST', `/api/charges/${body.data.id}/refund`, undefined, 'refund-key-1');
    expect(refunded.body.data.status).toBe('REFUNDED');
    expect((await request('GET', `/api/accounts/${accountId}/balance`)).body.data.balanceCents).toBe(0);
    expect((await request('GET', `/api/accounts/${accountId}/statement`)).body.meta.total).toBe(4);
  });

  it("refund fails entirely if the merchant doesn't have the net in balance", async () => {
    const { request, accountId } = await setup();
    const { body } = await request('POST', '/api/charges', { accountId, amountCents: 10_000, method: 'PIX' });
    await request('POST', `/api/charges/${body.data.id}/pay`, undefined, 'pay-key-0001');
    await request(
      'POST',
      '/api/pix/transfers',
      { fromAccountId: accountId, pixKey: 'fornecedor@outrobanco.com', amountCents: 5000, description: 'Fornecedor' },
      'pix-key-0001',
    );
    const refund = await request('POST', `/api/charges/${body.data.id}/refund`, undefined, 'refund-key-1');
    expect(refund.status).toBe(422);
    expect((await request('GET', `/api/charges/${body.data.id}`)).body.data.status).toBe('PAID');
    expect((await request('GET', `/api/accounts/${accountId}/balance`)).body.data.balanceCents).toBe(5000);
  });

  it("PATCH and DELETE only for pending charges; settlement can't be reversed directly", async () => {
    const { request, accountId } = await setup();
    const { body } = await request('POST', '/api/charges', { accountId, amountCents: 10_000, method: 'CREDIT' });
    const id = body.data.id;
    const patched = await request('PATCH', `/api/charges/${id}`, { installments: 12 });
    expect(patched.body.data.feeCents).toBe(1240);

    const paid = await request('POST', `/api/charges/${id}/pay`, undefined, 'pay-key-0001');
    expect((await request('PATCH', `/api/charges/${id}`, { amountCents: 1 })).status).toBe(409);
    expect((await request('DELETE', `/api/charges/${id}`)).status).toBe(409);

    const settlementId = paid.body.data.settlementTransactionId;
    expect((await request('POST', `/api/transactions/${settlementId}/reversal`, undefined, 'rev-key-01')).status).toBe(422);
  });

  it('cancels a pending charge and filters by status', async () => {
    const { request, accountId } = await setup();
    const { body } = await request('POST', '/api/charges', { accountId, amountCents: 500, method: 'PIX' });
    expect((await request('DELETE', `/api/charges/${body.data.id}`)).body.data.status).toBe('CANCELED');
    expect((await request('GET', `/api/charges?accountId=${accountId}&status=CANCELED`)).body.meta.total).toBe(1);
    expect((await request('GET', `/api/charges?status=PENDING`)).body.meta.total).toBe(0);
  });

  it('400 for debit in installments', async () => {
    const { request, accountId } = await setup();
    const response = await request('POST', '/api/charges', { accountId, amountCents: 500, method: 'DEBIT', installments: 2 });
    expect(response.status).toBe(400);
  });
});
