/**
 * What it is: tests of the workspace dispatcher (request to the signed-in user's workspace).
 * Why it exists: a request without a signed-in user must never open a database, and each user must reach only their own workspace.
 * Used by: `npm test`.
 */
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { createWorkspaceDispatcher } from '../../../src/workspaces/dispatcher.tsx';
import type { WorkspaceRegistry } from '../../../src/workspaces/WorkspaceRegistry.ts';

/** A fake registry whose workspaces answer with the email they were opened for. */
function fakeRegistry() {
  const open = vi.fn((email: string) => ({
    key: email,
    app: { fetch: () => new Response(`workspace of ${email}`) },
  }));
  return { open, registry: { open } as unknown as Pick<WorkspaceRegistry, 'open'> };
}

/** A test app: the email comes from the x-test-user header. */
function appWith(registry: Pick<WorkspaceRegistry, 'open'>) {
  const app = new Hono();
  app.all('/api/*', createWorkspaceDispatcher(registry, (c) => c.req.header('x-test-user') ?? null));
  return app;
}

describe('createWorkspaceDispatcher', () => {
  it('answers 401 without a signed-in user, and opens no workspace', async () => {
    const fake = fakeRegistry();
    const response = await appWith(fake.registry).request('/api/customers');
    expect(response.status).toBe(401);
    expect(fake.open).not.toHaveBeenCalled();
  });

  it('answers 401 for a blank email', async () => {
    const fake = fakeRegistry();
    const response = await appWith(fake.registry).request('/api/customers', { headers: { 'x-test-user': '   ' } });
    expect(response.status).toBe(401);
    expect(fake.open).not.toHaveBeenCalled();
  });

  it('sends each user to their own workspace', async () => {
    const fake = fakeRegistry();
    const app = appWith(fake.registry);
    const ana = await app.request('/api/customers', { headers: { 'x-test-user': 'ana@example.com' } });
    const bia = await app.request('/api/customers', { headers: { 'x-test-user': 'bia@example.com' } });
    expect(await ana.text()).toBe('workspace of ana@example.com');
    expect(await bia.text()).toBe('workspace of bia@example.com');
  });
});
