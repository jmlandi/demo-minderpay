/**
 * What it is: integration tests of the /api/accounts routes.
 */
import { describe, expect, it } from 'vitest';
import { personInput } from '../fixtures.ts';
import { createTestApp } from './testApp.ts';

async function setup() {
  const testApp = createTestApp();
  const customer = await testApp.request('POST', '/api/customers', personInput());
  return { ...testApp, customerId: customer.body.data.id as string };
}

describe('/api/accounts', () => {
  it('opens an account, checks the balance, blocks, unblocks and closes', async () => {
    const { request, customerId, analytics } = await setup();

    const created = await request('POST', '/api/accounts', { customerId });
    expect(created.status).toBe(201);
    const id = created.body.data.id;
    expect(created.body.data).toMatchObject({ branch: '0001', status: 'ACTIVE', balanceCents: 0 });
    expect(analytics.events.map((e) => e.event)).toEqual(['account_created']);

    const balance = await request('GET', `/api/accounts/${id}/balance`);
    expect(balance.body.data).toMatchObject({ accountId: id, balanceCents: 0 });

    expect((await request('PATCH', `/api/accounts/${id}`, { status: 'BLOCKED' })).body.data.status).toBe('BLOCKED');
    expect((await request('PATCH', `/api/accounts/${id}`, { status: 'ACTIVE' })).body.data.status).toBe('ACTIVE');

    const closed = await request('DELETE', `/api/accounts/${id}`);
    expect(closed.body.data.status).toBe('CLOSED');

    // A closed account never becomes active again (business rule → 422).
    expect((await request('PATCH', `/api/accounts/${id}`, { status: 'ACTIVE' })).status).toBe(422);
  });

  it('list with customer filter', async () => {
    const { request, customerId } = await setup();
    await request('POST', '/api/accounts', { customerId });
    const list = await request('GET', `/api/accounts?customerId=${customerId}`);
    expect(list.body.meta.total).toBe(1);
    expect(list.body.data[0].customerId).toBe(customerId);
  });

  it("PATCH doesn't accept CLOSED (closing is via DELETE)", async () => {
    const { request, customerId } = await setup();
    const { body } = await request('POST', '/api/accounts', { customerId });
    expect((await request('PATCH', `/api/accounts/${body.data.id}`, { status: 'CLOSED' })).status).toBe(400);
  });

  it('409 when opening a second account and when deleting a customer with an open account', async () => {
    const { request, customerId } = await setup();
    await request('POST', '/api/accounts', { customerId });
    expect((await request('POST', '/api/accounts', { customerId })).status).toBe(409);
    expect((await request('DELETE', `/api/customers/${customerId}`)).status).toBe(409);
  });

  it('404 when opening an account for a nonexistent customer', async () => {
    const { request } = await setup();
    const response = await request('POST', '/api/accounts', { customerId: '00000000-0000-4000-8000-000000000000' });
    expect(response.status).toBe(404);
  });
});
