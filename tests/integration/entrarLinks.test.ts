/**
 * What it is: integration test of the "Painel" link and the "Sair da conta" form on the /sign-in page, in local and web mode.
 * Why it exists: the links must appear only where a Google session exists (web mode), never in local mode.
 * Used by: `npm test`. Uses an in-memory database. No network.
 */
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.ts';
import { createContainer } from '../../src/container.ts';
import { IN_MEMORY, openDatabase } from '../../src/database/connection.ts';
import { runMigrations } from '../../src/database/migrate.ts';
import { FakeTracker } from '../fakes/FakeTracker.ts';

/** Builds the app in local mode (no webMode) or web mode, with the same database setup. */
function appFor(webMode: boolean | undefined) {
  const db = openDatabase(IN_MEMORY);
  runMigrations(db);
  const container = createContainer({ db, analytics: new FakeTracker() });
  return webMode === undefined ? createApp(container) : createApp(container, { webMode });
}

const HOST = { host: 'localhost:3000' };

describe('GET /sign-in links', () => {
  it('local mode shows neither the panel link nor the sign-out form', async () => {
    const html = await (await appFor(undefined).request('/sign-in', { headers: HOST })).text();
    expect(html).not.toContain('href="/admin"');
    expect(html).not.toContain('action="/auth/logout"');
    expect(html).not.toContain('Sair da conta');
  });

  it('web mode shows the panel link and the sign-out form', async () => {
    const response = await appFor(true).request('/sign-in', { headers: HOST });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('href="/admin">Painel</a>');
    expect(html).toContain('<form method="post" action="/auth/logout">');
    expect(html).toContain('Sair da conta');
  });
});
