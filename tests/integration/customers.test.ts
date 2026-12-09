/**
 * What it is: integration tests of the /api/customers routes (HTTP → in-memory SQLite).
 */
import { describe, expect, it } from 'vitest';
import { personInput, VALID_CNPJ } from '../fixtures.ts';
import { createTestApp } from './testApp.ts';

describe('/api/customers', () => {
  it('creates, gets, lists, changes and deletes a customer', async () => {
    const { request } = createTestApp();

    const created = await request('POST', '/api/customers', personInput({ phone: '(11) 98888-7777' }));
    expect(created.status).toBe(201);
    const id = created.body.data.id;
    expect(created.body.data.phone).toBe('11988887777');

    expect((await request('GET', `/api/customers/${id}`)).body.data.name).toBe('Ana Teste');

    const list = await request('GET', '/api/customers?page=1&limit=10');
    expect(list.body.meta).toEqual({ page: 1, limit: 10, total: 1 });

    const patched = await request('PATCH', `/api/customers/${id}`, { email: 'nova@example.com' });
    expect(patched.body.data.email).toBe('nova@example.com');

    expect((await request('DELETE', `/api/customers/${id}`)).status).toBe(204);
    expect((await request('GET', `/api/customers/${id}`)).status).toBe(404);
  });

  it('registers a PJ with a CNPJ', async () => {
    const { request } = createTestApp();
    const created = await request('POST', '/api/customers', personInput({ type: 'PJ', document: VALID_CNPJ }));
    expect(created.status).toBe(201);
  });

  it('400 for invalid input, with details per field', async () => {
    const { request } = createTestApp();
    const response = await request('POST', '/api/customers', { type: 'PF', name: 'A', email: 'x' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details.map((d: { field: string }) => d.field)).toContain('email');
  });

  it('400 for a CPF with a wrong check digit', async () => {
    const { request } = createTestApp();
    const response = await request('POST', '/api/customers', personInput({ document: '529.982.247-26' }));
    expect(response.status).toBe(400);
  });

  it('409 for a duplicate document', async () => {
    const { request } = createTestApp();
    await request('POST', '/api/customers', personInput());
    const response = await request('POST', '/api/customers', personInput());
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('DOCUMENT_ALREADY_EXISTS');
  });

  it("400 for an id that isn't a UUID and 404 for a nonexistent UUID", async () => {
    const { request } = createTestApp();
    expect((await request('GET', '/api/customers/abc')).status).toBe(400);
    expect((await request('GET', '/api/customers/00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
});
