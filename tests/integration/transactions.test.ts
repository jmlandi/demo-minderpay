/**
 * What it is: ledger integration tests — deposit, statement, reversal, immutability and atomicity.
 */
import { describe, expect, it } from 'vitest';
import { OTHER_VALID_CPF, personInput, VALID_CNPJ } from '../fixtures.ts';
import { createCustomerWithAccount, createTestApp } from './testApp.ts';

async function setup() {
  const testApp = createTestApp();
  const accountId = await createCustomerWithAccount(testApp.request, personInput());
  return { ...testApp, accountId };
}

describe('deposits and statement', () => {
  it('deposit shows up in the statement and the balance', async () => {
    const { request, accountId } = await setup();
    const deposit = await request('POST', `/api/accounts/${accountId}/deposits`, { amountCents: 4200 }, 'dep-key-01');
    expect(deposit.status).toBe(201);
    expect(deposit.body.data).toMatchObject({ type: 'DEPOSIT', category: 'INCOME', balanceAfterCents: 4200 });

    const statement = await request('GET', `/api/accounts/${accountId}/statement`);
    expect(statement.body.meta.total).toBe(1);
    expect((await request('GET', `/api/accounts/${accountId}/balance`)).body.data.balanceCents).toBe(4200);
  });

  it('filters by direction, type and period', async () => {
    const { request, accountId } = await setup();
    await request('POST', `/api/accounts/${accountId}/deposits`, { amountCents: 1000 }, 'dep-key-01');
    await request('POST', `/api/accounts/${accountId}/deposits`, { amountCents: 2000 }, 'dep-key-02');

    const credits = await request('GET', `/api/accounts/${accountId}/statement?direction=CREDIT&limit=1`);
    expect(credits.body.meta).toEqual({ page: 1, limit: 1, total: 2 });
    expect(credits.body.data[0].amountCents).toBe(2000); // most recent first

    expect((await request('GET', `/api/accounts/${accountId}/statement?type=PIX_OUT`)).body.meta.total).toBe(0);
    expect((await request('GET', `/api/accounts/${accountId}/statement?to=2000-01-01`)).body.meta.total).toBe(0);
    expect((await request('GET', '/api/transactions?type=DEPOSIT')).body.meta.total).toBe(2);
    expect((await request('GET', `/api/accounts/${accountId}/statement?from=ontem`)).status).toBe(400);
  });
});

describe('POST /api/transactions/:id/reversal', () => {
  it('reverses a deposit: new transaction, balance returned and original as REVERSED', async () => {
    const { request, accountId } = await setup();
    const deposit = await request('POST', `/api/accounts/${accountId}/deposits`, { amountCents: 3000 }, 'dep-key-01');
    const id = deposit.body.data.id;

    const reversal = await request('POST', `/api/transactions/${id}/reversal`, undefined, 'rev-key-01');
    expect(reversal.status).toBe(201);
    expect(reversal.body.data).toMatchObject({ type: 'REVERSAL', direction: 'DEBIT', relatedTransactionId: id });
    expect((await request('GET', `/api/transactions/${id}`)).body.data.status).toBe('REVERSED');
    expect((await request('GET', `/api/accounts/${accountId}/balance`)).body.data.balanceCents).toBe(0);

    const again = await request('POST', `/api/transactions/${id}/reversal`, undefined, 'rev-key-02');
    expect(again.status).toBe(409);
  });

  it('atomicity: if the recipient already spent the Pix, the reversal fails entirely', async () => {
    const { request, accountId: payerId } = await setup();
    const merchantId = await createCustomerWithAccount(
      request,
      personInput({ type: 'PJ', name: 'Loja', document: VALID_CNPJ }),
    );
    await request('POST', `/api/accounts/${merchantId}/pix-keys`, { keyType: 'CNPJ', keyValue: VALID_CNPJ });
    await request('POST', `/api/accounts/${payerId}/deposits`, { amountCents: 5000 }, 'dep-key-01');
    const pix = await request(
      'POST',
      '/api/pix/transfers',
      { fromAccountId: payerId, pixKey: VALID_CNPJ, amountCents: 5000, description: 'Compra' },
      'pix-key-0001',
    );
    // The merchant passes the money on to the outside, ending with a zero balance.
    await request(
      'POST',
      '/api/pix/transfers',
      { fromAccountId: merchantId, pixKey: 'fornecedor@outrobanco.com', amountCents: 5000, description: 'Fornecedor' },
      'pix-key-0002',
    );

    const reversal = await request('POST', `/api/transactions/${pix.body.data.id}/reversal`, undefined, 'rev-key-01');
    expect(reversal.status).toBe(422);
    // Nothing changed: the credit to the payer was undone too (ROLLBACK).
    expect((await request('GET', `/api/accounts/${payerId}/balance`)).body.data.balanceCents).toBe(0);
    expect((await request('GET', `/api/transactions/${pix.body.data.id}`)).body.data.status).toBe('COMPLETED');
  });

  it('422 when reversing a PIX_IN directly', async () => {
    const { request, accountId: payerId } = await setup();
    const otherId = await createCustomerWithAccount(request, personInput({ document: OTHER_VALID_CPF }));
    await request('POST', `/api/accounts/${otherId}/pix-keys`, { keyType: 'CPF', keyValue: OTHER_VALID_CPF });
    await request('POST', `/api/accounts/${payerId}/deposits`, { amountCents: 100 }, 'dep-key-01');
    await request(
      'POST',
      '/api/pix/transfers',
      { fromAccountId: payerId, pixKey: OTHER_VALID_CPF, amountCents: 100, description: 'Teste' },
      'pix-key-0001',
    );
    const received = await request('GET', `/api/accounts/${otherId}/statement`);
    const response = await request('POST', `/api/transactions/${received.body.data[0].id}/reversal`, undefined, 'rev-key-01');
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('NOT_REVERSIBLE');
  });
});

describe('ledger immutability', () => {
  it('the database refuses UPDATE and DELETE on transactions', async () => {
    const { request, accountId, db } = await setup();
    await request('POST', `/api/accounts/${accountId}/deposits`, { amountCents: 100 }, 'dep-key-01');
    expect(() => db.exec('UPDATE transactions SET amount_cents = 1')).toThrow(/imutável/);
    expect(() => db.exec('DELETE FROM transactions')).toThrow(/imutável/);
  });

  it('there are no PUT/DELETE routes for transactions', async () => {
    const { request, accountId } = await setup();
    const deposit = await request('POST', `/api/accounts/${accountId}/deposits`, { amountCents: 100 }, 'dep-key-01');
    expect((await request('DELETE', `/api/transactions/${deposit.body.data.id}`)).status).toBe(404);
  });

  it("an account with a balance can't be closed", async () => {
    const { request, accountId } = await setup();
    await request('POST', `/api/accounts/${accountId}/deposits`, { amountCents: 100 }, 'dep-key-01');
    const response = await request('DELETE', `/api/accounts/${accountId}`);
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('ACCOUNT_HAS_BALANCE');
  });
});
