/**
 * What it is: tests of how a new workspace is set up (migrations, demo data, app, shared agent and quote source).
 * Why it exists: a workspace must start with the demo data exactly once, answer like the main app,
 *   and use the same agent config and quote source as the server.
 * Used by: `npm test`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLlmClient, DEFAULT_AGENT_CONFIG, type AgentConfig } from '../../../src/agents/createLlmClient.ts';
import { IN_MEMORY, openDatabase, type DatabaseConnection } from '../../../src/database/connection.ts';
import type { IQuoteSource } from '../../../src/quotes/IQuoteSource.ts';
import { AnalyticsHub } from '../../../src/workspaces/AnalyticsHub.ts';
import { createWorkspaceApp } from '../../../src/workspaces/workspaceApp.ts';
import { QuotaBook } from '../../../src/agents/QuotaBook.ts';
import type { WorkspaceApp } from '../../../src/workspaces/WorkspaceRegistry.ts';

vi.mock('../../../src/agents/createLlmClient.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/agents/createLlmClient.ts')>();
  return { ...actual, createLlmClient: vi.fn(() => ({})) };
});

const HOST = 'localhost';
const AGENT: AgentConfig = { ...DEFAULT_AGENT_CONFIG, mode: 'llm' };
const FAKE_QUOTE = 'A quote from the server quote source';

/** A quote source that always returns one fake quote. */
function fakeQuoteSource(): IQuoteSource {
  return { fetchQuotes: async () => [{ text: FAKE_QUOTE, author: 'Test Author' }] };
}

const KEY = 'a'.repeat(32);

function freshWorkspace(db: DatabaseConnection): WorkspaceApp {
  return createWorkspaceApp(db, KEY, {
    allowedHosts: [HOST],
    agent: AGENT,
    quoteSource: fakeQuoteSource(),
    hub: new AnalyticsHub(),
    quotas: new QuotaBook(30),
  });
}

/** Signs in as the first seeded person and returns the session cookie. */
async function signIn(app: WorkspaceApp, db: DatabaseConnection): Promise<string> {
  const { id } = db.prepare("SELECT id FROM customers WHERE type = 'PF' LIMIT 1").get() as { id: string };
  const response = await app.fetch(
    new Request(`http://${HOST}/entrar`, {
      method: 'POST',
      headers: { host: HOST, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ customerId: id }),
    }),
  );
  return (response.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

beforeEach(() => {
  vi.mocked(createLlmClient).mockClear();
});

describe('createWorkspaceApp', () => {
  it('seeds the demo data once and answers the health check', async () => {
    const db = openDatabase(IN_MEMORY);
    const app = freshWorkspace(db);

    const customers = () => (db.prepare('SELECT COUNT(*) AS n FROM customers').get() as { n: number }).n;
    expect(customers()).toBe(2);

    const response = await app.fetch(new Request(`http://${HOST}/api/health`, { headers: { host: HOST } }));
    expect(response.status).toBe(200);

    freshWorkspace(db);
    expect(customers()).toBe(2);
    db.close();
  });

  it('uses the server quote source: the welcome page after sign-in shows its quote', async () => {
    const db = openDatabase(IN_MEMORY);
    const app = freshWorkspace(db);
    const cookie = await signIn(app, db);

    const page = await app.fetch(new Request(`http://${HOST}/boas-vindas`, { headers: { host: HOST, cookie } }));
    expect(await page.text()).toContain(FAKE_QUOTE);
    db.close();
  });

  it('uses the server agent config for the agents', () => {
    const db = openDatabase(IN_MEMORY);
    freshWorkspace(db);
    expect(createLlmClient).toHaveBeenCalledWith(AGENT);
    db.close();
  });
});
