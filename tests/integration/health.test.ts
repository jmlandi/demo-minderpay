/**
 * What it is: integration test of the health endpoint and of the error format for a nonexistent route.
 */
import { describe, expect, it } from 'vitest';
import { createTestApp } from './testApp.ts';

describe('GET /api/health', () => {
  it('responds ok', async () => {
    const { request } = createTestApp();
    const response = await request('GET', '/api/health');
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('ok');
  });

  it('GET /healthz answers "ok" as plain text, with no sign-in', async () => {
    const { app } = createTestApp();
    const response = await app.request('/healthz', { headers: { host: 'localhost:3000' } });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('ok');
  });

  it('a nonexistent route returns an error in the standard format', async () => {
    const { request } = createTestApp();
    const response = await request('GET', '/api/nao-existe');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('the "Sign in as…" screen is server-rendered HTML', async () => {
    const { app } = createTestApp();
    const response = await app.request('/sign-in', { headers: { host: 'localhost:3000' } });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('<!DOCTYPE html>');
  });
});
