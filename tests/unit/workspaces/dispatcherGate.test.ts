/**
 * What it is: tests of the sign-in gate part of the dispatcher: the redirect for browsers, JSON for the API, and the "full" page.
 * Why it exists: a visitor in a browser must land on the sign-in screen, an API client must get a plain 401, and a
 *   refused new user must see the full page (503), never a stack trace.
 * Used by: `npm test`.
 */
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { createWorkspaceDispatcher } from '../../../src/workspaces/dispatcher.tsx';
import { WorkspaceLimitError, type WorkspaceRegistry } from '../../../src/workspaces/WorkspaceRegistry.ts';

/** A registry whose open() refuses one email with the cap error and answers the others. */
function registryRefusing(refused: string): Pick<WorkspaceRegistry, 'open'> {
  return {
    open: (email: string) => {
      if (email === refused) throw new WorkspaceLimitError();
      return { key: email, db: null as never, app: { fetch: () => new Response('workspace') } };
    },
  } as Pick<WorkspaceRegistry, 'open'>;
}

/** A test app: the email comes from the x-test-user header. */
function appWith(registry: Pick<WorkspaceRegistry, 'open'>) {
  const app = new Hono();
  app.all('*', createWorkspaceDispatcher(registry, (c) => c.req.header('x-test-user') ?? null));
  return app;
}

describe('dispatcher: no signed-in user', () => {
  it('sends a browser page request to the sign-in screen', async () => {
    const response = await appWith(registryRefusing('')).request('/', { headers: { accept: 'text/html,*/*' } });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/auth/login');
  });

  it('answers an API request with JSON 401, not a redirect', async () => {
    const response = await appWith(registryRefusing('')).request('/api/health', { headers: { accept: 'application/json' } });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
  });

  it('answers a form post with JSON 401, not a redirect', async () => {
    const response = await appWith(registryRefusing('')).request('/sign-in', { method: 'POST', headers: { accept: 'text/html' } });
    expect(response.status).toBe(401);
  });
});

describe('dispatcher: workspace cap', () => {
  it('answers 503 with the full page when a new user is refused', async () => {
    const response = await appWith(registryRefusing('nova@minders.io')).request('/', {
      headers: { 'x-test-user': 'nova@minders.io', accept: 'text/html' },
    });
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('Too many people are testing right now. Try again later.');
  });

  it('lets other users through', async () => {
    const response = await appWith(registryRefusing('nova@minders.io')).request('/', {
      headers: { 'x-test-user': 'ana@minders.io' },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('workspace');
  });

  it('rethrows any other error', async () => {
    const broken = { open: () => { throw new Error('disk gone'); } } as unknown as Pick<WorkspaceRegistry, 'open'>;
    const app = appWith(broken);
    app.onError((error, c) => c.text(error.message, 500));
    const response = await app.request('/', { headers: { 'x-test-user': 'ana@minders.io' } });
    expect(response.status).toBe(500);
  });
});
