/**
 * What it is: integration tests of the admin panel (/admin) and the local test sign-in, through the real gated app.
 * Why it exists: the analyst's keys and workspace must never leak into a page, a log line or another user's data,
 *   and the panel must act only on the signed-in user's workspace.
 */
import { existsSync, mkdtempSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminService } from '../../src/admin/AdminService.ts';
import { GoogleOidcClient } from '../../src/auth/GoogleOidcClient.ts';
import { createGatedApp } from '../../src/auth/gatedApp.ts';
import { SessionStore } from '../../src/auth/SessionStore.ts';
import { DEFAULT_AGENT_CONFIG } from '../../src/agents/createLlmClient.ts';
import { createQuoteSource } from '../../src/quotes/createQuoteSource.ts';
import { AnalyticsHub } from '../../src/workspaces/AnalyticsHub.ts';
import { WorkspaceAnalytics } from '../../src/workspaces/WorkspaceAnalytics.ts';
import type { HttpPost } from '../../src/analytics/httpPost.ts';
import { createWorkspaceApp } from '../../src/workspaces/workspaceApp.ts';
import { QuotaBook } from '../../src/agents/QuotaBook.ts';
import { WorkspaceRegistry } from '../../src/workspaces/WorkspaceRegistry.ts';
import { TRACKING_PLAN } from '../../src/analytics/trackingPlan.ts';

const ORIGIN = 'http://localhost:3000';
const EMAIL = 'analista@minders.io';
const OTHER = 'outra@minders.io';
const SECRET = 'workspace-secret-for-tests-0123456789abcdef';
const BRAZE_KEY = 'braze-key-abcdef-3456';
const ALLOWED = ['localhost'];

let dir: string;
let logged: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mp-admin-'));
  logged = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logged.push(args.map(String).join(' '));
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

interface Gate {
  get: (path: string, init?: { cookie?: string; json?: boolean; lastEventId?: string }) => Promise<Response>;
  head: (path: string, init?: { cookie?: string }) => Promise<Response>;
  post: (path: string, form?: Record<string, string>, init?: { cookie?: string; origin?: string | null }) => Promise<Response>;
  registry: WorkspaceRegistry;
  hub: AnalyticsHub;
  sessions: SessionStore;
  quotas: QuotaBook;
  postJson: (path: string, body: unknown, cookie: string) => Promise<Response>;
  /** Every vendor request the open workspaces sent (a fake sender: nothing leaves the test). */
  sent: Array<{ url: string; body: string }>;
}

/** The gated app in local test sign-in mode (no Google client). */
function gate(
  options: {
    agentMode?: 'mock' | 'llm';
    dailyLimit?: number;
    live?: { heartbeatMs?: number; maxStreamMs?: number };
    domain?: string;
    maxWorkspaces?: number;
  } = {},
): Gate {
  const sessions = new SessionStore();
  const sent: Array<{ url: string; body: string }> = [];
  const sendVendor: HttpPost = async (url, request) => {
    sent.push({ url, body: request.body });
    return { ok: true, status: 200 };
  };
  const hub = new AnalyticsHub(() => new WorkspaceAnalytics({ post: sendVendor }));
  const quotas = new QuotaBook(options.dailyLimit ?? 30);
  const registry = new WorkspaceRegistry({
    dir,
    secret: SECRET,
    maxWorkspaces: options.maxWorkspaces,
    createApp: (db, key) =>
      createWorkspaceApp(db, key, {
        allowedHosts: ALLOWED,
        agent: { ...DEFAULT_AGENT_CONFIG, mode: options.agentMode ?? 'mock' },
        quoteSource: createQuoteSource('local'),
        hub,
        quotas,
      }),
    onDelete: (key) => hub.drop(key),
  });
  const admin = new AdminService({ registry, hub });
  const app = createGatedApp({
    registry,
    sessions,
    devLoginEmail: EMAIL,
    admin,
    dailyLimit: 30,
    onSignOut: (email) => hub.drop(registry.keyFor(email)),
    allowedHosts: ALLOWED,
    secureCookies: false,
    domain: options.domain ?? 'minders.io',
    publicUrl: ORIGIN,
    live: options.live,
  });
  const get = async (path: string, init: { cookie?: string; json?: boolean; lastEventId?: string } = {}) =>
    app.request(path, {
      headers: {
        host: 'localhost:3000',
        ...(init.cookie ? { cookie: init.cookie } : {}),
        ...(init.lastEventId ? { 'last-event-id': init.lastEventId } : {}),
        ...(init.json ? { accept: 'application/json' } : { accept: 'text/html' }),
      },
    });
  const head = async (path: string, init: { cookie?: string } = {}) =>
    app.request(path, {
      method: 'HEAD',
      headers: { host: 'localhost:3000', accept: 'text/html', ...(init.cookie ? { cookie: init.cookie } : {}) },
    });
  const post = async (
    path: string,
    form: Record<string, string> = {},
    init: { cookie?: string; origin?: string | null } = {},
  ) => {
    const headers: Record<string, string> = {
      host: 'localhost:3000',
      'content-type': 'application/x-www-form-urlencoded',
    };
    if (init.origin !== null) headers.origin = init.origin ?? ORIGIN;
    if (init.cookie) headers.cookie = init.cookie;
    return app.request(path, { method: 'POST', headers, body: new URLSearchParams(form).toString() });
  };
  const postJson = async (path: string, body: unknown, cookie: string) =>
    app.request(path, {
      method: 'POST',
      headers: { host: 'localhost:3000', origin: ORIGIN, cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  return { get, head, post, postJson, registry, hub, sessions, quotas, sent };
}

/** Returns the id of the first demo account the signed-in user sees. */
async function firstAccountId(g: Gate, cookie: string): Promise<string> {
  const body = (await (await g.get('/api/accounts', { cookie, json: true })).json()) as { data: Array<{ id: string }> };
  const id = body.data[0]?.id;
  if (!id) throw new Error('the demo has no accounts');
  return id;
}

/** Signs in with the local test sign-in and returns the session cookie. */
async function signIn(g: Gate): Promise<string> {
  const response = await g.post('/auth/dev');
  expect(response.status).toBe(302);
  expect(response.headers.get('location')).toBe('/admin');
  const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  expect(cookie.startsWith('mp_auth=')).toBe(true);
  return cookie;
}

async function html(response: Response): Promise<string> {
  return response.text();
}

/** Reads an event stream until `until` is true, the stream ends, or the time runs out. Cancels what is still open. */
async function readSse(
  response: Response,
  until: (text: string) => boolean = () => false,
  timeoutMs = 2000,
): Promise<{ text: string; ended: boolean }> {
  if (!response.body) throw new Error('the response has no body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const deadline = new Promise<'timeout'>((resolve) => setTimeout(resolve, timeoutMs, 'timeout'));
  let text = '';
  for (;;) {
    const next = await Promise.race([reader.read(), deadline]);
    if (next === 'timeout') break;
    if (next.done) return { text, ended: true };
    text += decoder.decode(next.value, { stream: true });
    if (until(text)) break;
  }
  await reader.cancel();
  return { text, ended: false };
}

const PIX_TRANSFER = {
  accountId: '11111111-1111-4111-8111-111111111111',
  transactionId: '22222222-2222-4222-8222-222222222222',
  amountCents: 1500,
  isInternal: false,
} as const;

describe('admin panel: access', () => {
  it('without a session, the panel sends the browser to the sign-in page', async () => {
    const g = gate();
    for (const path of ['/admin', '/admin/keys', '/admin/database']) {
      const response = await g.get(path);
      expect(response.status, path).toBe(302);
      expect(response.headers.get('location'), path).toBe('/auth/login');
    }
  });

  it('with a session, the three tabs answer and show the email only once', async () => {
    const g = gate();
    const cookie = await signIn(g);
    for (const path of ['/admin', '/admin/keys', '/admin/database']) {
      const response = await g.get(path, { cookie });
      expect(response.status, path).toBe(200);
      const body = await html(response);
      expect(body.split(EMAIL).length - 1, path).toBe(1);
    }
  });

  it('the sidebar has a sign-out form that posts to /auth/logout', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const body = await html(await g.get('/admin', { cookie }));
    expect(body).toMatch(/<form[^>]*method="post"[^>]*action="\/auth\/logout"[^>]*>/);
    expect(body).toMatch(/<button type="submit" class="m-admin-btn m-admin-btn--signout"[^>]*>\s*Sign out\s*<\/button>/);
  });

  it('a POST without the page origin is refused (CSRF)', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const response = await g.post('/admin/keys/delete', {}, { cookie, origin: 'https://evil.example' });
    expect(response.status).toBe(403);
  });
});

describe('admin panel: keys', () => {
  it('saves a key: the page shows only the mask and the raw key never appears in any response', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const saved = await g.post('/admin/keys', { brazeApiKey: BRAZE_KEY, sendForReal: 'on' }, { cookie });
    expect(saved.status).toBe(303);
    expect(saved.headers.get('location')).toBe('/admin/keys?ok=keys-saved');

    const page = await html(await g.get('/admin/keys', { cookie }));
    expect(page).toContain('Current: ••••3456');
    expect(page).not.toContain(BRAZE_KEY);
    expect(page).toContain('value="" autocomplete="off"');

    const overview = await html(await g.get('/admin', { cookie }));
    expect(overview).not.toContain(BRAZE_KEY);
    expect(overview).toContain('Sending for real');
  });

  it('keys saved after a clear reach a workspace that was already open, with no reset in between', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const accountId = await firstAccountId(g, cookie);
    const cleared = await g.post('/admin/keys/delete', {}, { cookie });
    expect(cleared.status).toBeLessThan(400);
    const saved = await g.post('/admin/keys', { brazeApiKey: BRAZE_KEY, sendForReal: 'on' }, { cookie });
    expect(saved.headers.get('location')).toBe('/admin/keys?ok=keys-saved');

    const response = await g.postJson('/api/agent/balance-summary', { accountId, period: '7d' }, cookie);
    expect(response.status).toBe(200);
    const brazeEvents = g.sent.filter((request) => request.url.endsWith('/users/track'));
    expect(brazeEvents.some((request) => request.body.includes('agent_summary_requested'))).toBe(true);
  });

  it('an invalid Braze endpoint is refused, and the old keys are kept', async () => {
    const g = gate();
    const cookie = await signIn(g);
    await g.post('/admin/keys', { brazeApiKey: BRAZE_KEY }, { cookie });

    const refused = await g.post(
      '/admin/keys',
      { brazeApiKey: 'nova-chave-zz', brazeEndpoint: 'https://evil.example.com' },
      { cookie },
    );
    expect(refused.status).toBe(303);
    expect(refused.headers.get('location')).toBe('/admin/keys?error=keys');

    const page = await html(await g.get('/admin/keys?error=keys', { cookie }));
    expect(page).toContain('Current: ••••3456');
    expect(page).not.toContain('nova-chave-zz');
    expect(page).not.toContain(BRAZE_KEY);
  });

  it('an empty secret field keeps the current key', async () => {
    const g = gate();
    const cookie = await signIn(g);
    await g.post('/admin/keys', { brazeApiKey: BRAZE_KEY }, { cookie });
    await g.post('/admin/keys', { brazeApiKey: '', airbridgeAppName: 'demo_app' }, { cookie });

    const page = await html(await g.get('/admin/keys', { cookie }));
    expect(page).toContain('Current: ••••3456');
    expect(page).toContain('value="demo_app"');
  });

  it('"Delete all keys" drops every key', async () => {
    const g = gate();
    const cookie = await signIn(g);
    await g.post('/admin/keys', { brazeApiKey: BRAZE_KEY }, { cookie });

    const cleared = await g.post('/admin/keys/delete', {}, { cookie });
    expect(cleared.headers.get('location')).toBe('/admin/keys?ok=keys-deleted');
    const page = await html(await g.get('/admin/keys', { cookie }));
    expect(page).toContain('No key saved');
  });
});

describe('admin panel: database', () => {
  it('reset recreates the demo data, and keeps the keys', async () => {
    const g = gate();
    const cookie = await signIn(g);
    await g.post('/admin/keys', { brazeApiKey: BRAZE_KEY }, { cookie });
    const workspace = g.registry.open(EMAIL);
    // Orders reference customers; turn the check off only to empty the table for this test.
    workspace.db.pragma('foreign_keys = OFF');
    workspace.db.prepare('DELETE FROM customers').run();
    workspace.db.pragma('foreign_keys = ON');
    expect((workspace.db.prepare('SELECT COUNT(*) AS n FROM customers').get() as { n: number }).n).toBe(0);

    const reset = await g.post('/admin/database/reset', {}, { cookie });
    expect(reset.headers.get('location')).toBe('/admin/database?ok=database-reset');
    const after = g.registry.open(EMAIL);
    expect((after.db.prepare('SELECT COUNT(*) AS n FROM customers').get() as { n: number }).n).toBeGreaterThan(0);
    expect(g.hub.for(g.registry.keyFor(EMAIL)).keys().brazeApiKey).toBe(BRAZE_KEY);
  });

  it('the AI allowance spent before a reset is still spent after it', async () => {
    const g = gate({ agentMode: 'llm', dailyLimit: 1 });
    const cookie = await signIn(g);
    const firstId = await firstAccountId(g, cookie);
    const ask = (accountId: string) => g.postJson('/api/agent/balance-summary', { accountId, period: '7d' }, cookie);

    // The first call takes the only allowance; the second is over the limit and falls back to the mock.
    expect((await ask(firstId)).status).toBe(200);
    expect((await ask(firstId)).status).toBe(200);
    const key = g.registry.keyFor(EMAIL);
    expect(g.quotas.for(key).usage()).toEqual({ used: 1, limit: 1 });

    const reset = await g.post('/admin/database/reset', {}, { cookie });
    expect(reset.headers.get('location')).toBe('/admin/database?ok=database-reset');

    // The reset recreates the demo accounts (new ids). The allowance is the same object: no new calls for today.
    const afterAsk = await ask(await firstAccountId(g, cookie));
    expect(afterAsk.status).toBe(200);
    expect(((await afterAsk.json()) as { data: { source: string } }).data.source).toBe('mock');
    expect(g.quotas.for(key).usage()).toEqual({ used: 1, limit: 1 });
  });

  it('delete without the confirmation is refused and the file stays', async () => {
    const g = gate();
    const cookie = await signIn(g);
    g.registry.open(EMAIL);
    const key = g.registry.keyFor(EMAIL);

    const refused = await g.post('/admin/database/delete', {}, { cookie });
    expect(refused.headers.get('location')).toBe('/admin/database?error=confirm');
    expect(existsSync(join(dir, `${key}.db`))).toBe(true);
  });

  it('delete with the confirmation removes the file and the keys; the next visit creates a fresh demo', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const key = g.registry.keyFor(EMAIL);
    g.registry.open(EMAIL);
    await g.post('/admin/keys', { brazeApiKey: BRAZE_KEY }, { cookie });

    const deleted = await g.post('/admin/database/delete', { confirm: 'yes' }, { cookie });
    expect(deleted.headers.get('location')).toBe('/admin/database?ok=database-deleted');
    expect(existsSync(join(dir, `${key}.db`))).toBe(false);
    expect(g.hub.for(key).keys().brazeApiKey).toBe('');

    await g.get('/', { cookie });
    expect(existsSync(join(dir, `${key}.db`))).toBe(true);
  });

  it('"Clean up idle databases now" reports how many idle workspaces were removed', async () => {
    const g = gate();
    const cookie = await signIn(g);
    g.registry.open(OTHER);
    const otherKey = g.registry.keyFor(OTHER);
    const fourDaysAgo = (Date.now() - 4 * 24 * 60 * 60 * 1000) / 1000;
    utimesSync(join(dir, `${otherKey}.db`), fourDaysAgo, fourDaysAgo);

    const cleaned = await g.post('/admin/database/cleanup', {}, { cookie });
    expect(cleaned.headers.get('location')).toBe('/admin/database?ok=cleaned&n=1');
    const page = await html(await g.get('/admin/database?ok=cleaned&n=1', { cookie }));
    expect(page).toContain('1 removed.');
    expect(existsSync(join(dir, `${otherKey}.db`))).toBe(false);
  });
});

describe('admin panel: ao vivo and guia', () => {
  it('without a session, the live page, the stream and the guide send the browser to sign-in', async () => {
    const g = gate();
    for (const path of ['/admin/live', '/admin/live/stream', '/admin/guide']) {
      const response = await g.get(path);
      expect(response.status, path).toBe(302);
      expect(response.headers.get('location'), path).toBe('/auth/login');
    }
  });

  it('the live page marks its tab, loads the script with defer, and has no inline script or style', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const body = await html(await g.get('/admin/live', { cookie }));
    expect(body).toContain('aria-current="page">Live</a>');
    expect(body).toMatch(/<script src="\/static\/js\/live\.js"[^>]*defer/);
    expect(body).toContain('class="m-admin-btn m-admin-btn--secondary" id="live-pause"');
    expect(body).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(body).not.toContain(' style="');
    expect(body.split(EMAIL).length - 1).toBe(1);
  });

  it('the tabs follow the order: Overview, Live, Keys, Database, Guide', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const body = await html(await g.get('/admin', { cookie }));
    const order = ['Overview', 'Live', 'Keys', 'Database', 'Guide'].map((label) => body.indexOf(`>${label}</a>`));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('the overview counts the events in the live feed', async () => {
    const g = gate();
    const cookie = await signIn(g);
    g.hub.for(g.registry.keyFor(EMAIL)).tracker.track('pix_sent', PIX_TRANSFER);
    const body = await html(await g.get('/admin', { cookie }));
    expect(body).toMatch(/Recent events<\/h2>\s*<p class="m-admin__kpi-value">1<\/p>/);
  });

  it('a tracked event reaches the stream with its id, name, and the mode of each destination, and no email', async () => {
    const g = gate();
    const cookie = await signIn(g);
    g.hub.for(g.registry.keyFor(EMAIL)).tracker.track('pix_sent', PIX_TRANSFER);

    const response = await g.get('/admin/live/stream', { cookie });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('cache-control')).toBe('no-cache');
    expect(response.headers.get('x-accel-buffering')).toBe('no');

    const { text } = await readSse(response, (sofar) => sofar.includes('\n\n'));
    expect(text).toContain('event: entry');
    expect(text).toContain('id: 1');
    const data = text.split('\n').find((line) => line.startsWith('data: ')) ?? '';
    expect(JSON.parse(data.slice('data: '.length))).toMatchObject({
      id: 1,
      kind: 'event',
      name: 'pix_sent',
      destinations: [
        { name: 'amplitude', mode: 'dry_run' },
        { name: 'braze', mode: 'dry_run' },
        { name: 'airbridge', mode: 'dry_run' },
      ],
    });
    expect(text).not.toContain(EMAIL);
  });

  it('Last-Event-ID skips the entries the browser already showed', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const workspace = g.hub.for(g.registry.keyFor(EMAIL));
    workspace.tracker.track('pix_sent', PIX_TRANSFER);
    workspace.tracker.track('pix_sent', PIX_TRANSFER);

    const response = await g.get('/admin/live/stream', { cookie, lastEventId: '1' });
    const { text } = await readSse(response, (sofar) => sofar.includes('\n\n'));
    expect(text).toContain('id: 2');
    expect(text).not.toContain('id: 1\n');
  });

  it('a stream with the sign-in gone ends at its next heartbeat, without waiting for the maximum time', async () => {
    const g = gate({ live: { heartbeatMs: 10, maxStreamMs: 60_000 } });
    const cookie = await signIn(g);
    const response = await g.get('/admin/live/stream', { cookie });
    const signedOut = await g.post('/auth/logout', {}, { cookie });
    expect(signedOut.status).toBe(302);

    const { text, ended } = await readSse(response, () => false, 2000);
    expect(ended).toBe(true);
    expect(text).toBe('');
  });

  it('after sign-out, an event that arrives before the next heartbeat is not sent to the stream', async () => {
    const g = gate({ live: { heartbeatMs: 60_000, maxStreamMs: 60_000 } });
    const cookie = await signIn(g);
    const workspace = g.hub.for(g.registry.keyFor(EMAIL));
    const response = await g.get('/admin/live/stream', { cookie });
    await g.post('/auth/logout', {}, { cookie });

    workspace.tracker.track('pix_sent', PIX_TRANSFER);
    const { text, ended } = await readSse(response, () => false, 2000);
    expect(ended).toBe(true);
    expect(text).not.toContain('event: entry');
  });

  it('a HEAD request on the stream is refused with 405 and takes no slot, so three of them do not block the real streams', async () => {
    const g = gate({ live: { heartbeatMs: 1000, maxStreamMs: 60_000 } });
    const cookie = await signIn(g);
    for (let i = 0; i < 3; i += 1) {
      const response = await g.head('/admin/live/stream', { cookie });
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('GET');
    }

    const opened: Response[] = [];
    for (let i = 0; i < 3; i += 1) opened.push(await g.get('/admin/live/stream', { cookie }));
    expect(opened.every((response) => response.status === 200)).toBe(true);
    for (const response of opened) await response.body?.cancel();
  });

  it('a stream whose browser never reads frees its slot at the maximum time, so a new stream can open', async () => {
    const g = gate({ live: { heartbeatMs: 1000, maxStreamMs: 50 } });
    const cookie = await signIn(g);
    const workspace = g.hub.for(g.registry.keyFor(EMAIL));
    workspace.tracker.track('pix_sent', PIX_TRANSFER);
    workspace.tracker.track('pix_sent', PIX_TRANSFER);
    // Never read. In-process the writes do not block, so this checks the max-time release, not a stuck write.
    const stuck: Response[] = [];
    for (let i = 0; i < 3; i += 1) stuck.push(await g.get('/admin/live/stream', { cookie }));
    await new Promise((resolve) => setTimeout(resolve, 150));

    const next = await g.get('/admin/live/stream', { cookie });
    expect(next.status).toBe(200);
    await next.body?.cancel();
    for (const response of stuck) await response.body?.cancel();
  });

  it('the stream ends at the maximum time', async () => {
    const g = gate({ live: { heartbeatMs: 1000, maxStreamMs: 30 } });
    const cookie = await signIn(g);
    const { ended } = await readSse(await g.get('/admin/live/stream', { cookie }), () => false, 2000);
    expect(ended).toBe(true);
  });

  it('a fourth open stream for the same user is refused with 429 and a fixed text', async () => {
    const g = gate({ live: { heartbeatMs: 1000, maxStreamMs: 60_000 } });
    const cookie = await signIn(g);
    const opened: Response[] = [];
    for (let i = 0; i < 3; i += 1) opened.push(await g.get('/admin/live/stream', { cookie }));
    expect(opened.every((response) => response.status === 200)).toBe(true);

    const refused = await g.get('/admin/live/stream', { cookie });
    expect(refused.status).toBe(429);
    expect(await refused.text()).toBe('Too many open connections.');
    for (const response of opened) await response.body?.cancel();
  });

  it('the guide lists every tracked event with its destinations, and shows no secret or inline code', async () => {
    const g = gate();
    const cookie = await signIn(g);
    await g.post('/admin/keys', { brazeApiKey: BRAZE_KEY }, { cookie });
    const body = await html(await g.get('/admin/guide', { cookie }));
    expect(body).toContain('aria-current="page">Guide</a>');
    expect(body).toContain('Sessions</h2>');
    expect(body).toContain('after 30 idle minutes');
    expect(body).toContain('one session can hold several agent conversations');
    for (const name of Object.keys(TRACKING_PLAN)) expect(body, name).toContain(name);
    expect(body).toContain(`<td>${TRACKING_PLAN.pix_sent.description}</td>`);
    expect(body).toContain('<td><span class="m-admin__tag">Transfer</span></td>');
    for (const label of ['Amplitude', 'Braze', 'AirBridge', 'Amplitude AI']) expect(body).toContain(label);
    expect(body).not.toContain(' style="');
    expect(body).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(body).not.toContain(BRAZE_KEY);
    expect(body.split(EMAIL).length - 1).toBe(1);
  });
});

describe('local test sign-in and sign-out', () => {
  it('the sign-in page shows the test button, not the Google link', async () => {
    const g = gate();
    const page = await html(await g.get('/auth/login'));
    expect(page).toContain('Sign in (local test mode)');
    expect(page).not.toContain('/auth/start');
  });

  it('the Google routes answer 404 in test mode', async () => {
    const g = gate();
    expect((await g.get('/auth/start')).status).toBe(404);
    expect((await g.get('/auth/callback?state=x&code=y')).status).toBe(404);
  });

  it('with Google on, the test sign-in route answers 404', async () => {
    const sessions = new SessionStore();
    const registry = new WorkspaceRegistry({
      dir,
      secret: SECRET,
      createApp: (db, key) =>
        createWorkspaceApp(db, key, {
          allowedHosts: ALLOWED,
          agent: { ...DEFAULT_AGENT_CONFIG, mode: 'mock' },
          quoteSource: createQuoteSource('local'),
          hub: new AnalyticsHub(),
          quotas: new QuotaBook(30),
        }),
    });
    const app = createGatedApp({
      registry,
      sessions,
      oidc: new GoogleOidcClient({
        clientId: 'client-id.apps.googleusercontent.com',
        clientSecret: 'client-secret-for-tests',
        publicUrl: ORIGIN,
        allowedDomain: 'minders.io',
        fetch: vi.fn(),
        now: () => Date.now(),
      }),
      devLoginEmail: EMAIL,
      admin: new AdminService({ registry, hub: new AnalyticsHub() }),
      dailyLimit: 30,
      allowedHosts: ALLOWED,
      secureCookies: false,
      domain: 'minders.io',
      publicUrl: ORIGIN,
    });
    const response = await app.request('/auth/dev', {
      method: 'POST',
      headers: { host: 'localhost:3000', origin: ORIGIN },
    });
    expect(response.status).toBe(404);
  });

  it('sign-out drops the keys, ends the session, and the panel and the workspace ask for sign-in again', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const key = g.registry.keyFor(EMAIL);
    await g.post('/admin/keys', { brazeApiKey: BRAZE_KEY }, { cookie });
    const sessionId = cookie.slice('mp_auth='.length);

    const out = await g.post('/auth/logout', {}, { cookie });
    expect(out.status).toBe(302);
    expect(out.headers.get('location')).toBe('/auth/login');
    expect(out.headers.get('set-cookie') ?? '').toContain('mp_auth=;');
    expect(g.sessions.get(sessionId)).toBeNull();
    expect(g.hub.for(key).keys().brazeApiKey).toBe('');

    const panel = await g.get('/admin', { cookie });
    expect(panel.status).toBe(302);
    expect(panel.headers.get('location')).toBe('/auth/login');
    const workspace = await g.get('/', { cookie, json: true });
    expect(workspace.status).toBe(401);
  });

  it('the log lines never show the email or a key', async () => {
    const g = gate();
    const cookie = await signIn(g);
    await g.post('/admin/keys', { brazeApiKey: BRAZE_KEY, sendForReal: 'on' }, { cookie });
    await g.post('/admin/database/cleanup', {}, { cookie });
    await g.post('/auth/logout', {}, { cookie });
    expect(logged.length).toBeGreaterThan(0);
    for (const line of logged) {
      expect(line).not.toContain(EMAIL);
      expect(line).not.toContain(BRAZE_KEY);
    }
  });
});

/** Every Portuguese accented letter the old screens used. An English page has none of them. */
const PORTUGUESE_LETTERS = /[ãõçáéíóúâêô]/i;

describe('admin panel: English only, sidebar actions and intro', () => {
  it('every admin tab and notice is in English', async () => {
    const g = gate();
    const cookie = await signIn(g);
    g.registry.open(EMAIL);
    const paths = [
      '/admin',
      '/admin/live',
      '/admin/keys',
      '/admin/database',
      '/admin/guide',
      '/admin/keys?ok=keys-saved',
      '/admin/keys?ok=keys-deleted',
      '/admin/keys?error=keys',
      '/admin/database?ok=database-reset',
      '/admin/database?ok=database-deleted',
      '/admin/database?ok=cleaned&n=2',
      '/admin/database?error=confirm',
    ];
    for (const path of paths) {
      const body = await html(await g.get(path, { cookie }));
      expect(body, path).toContain('<html lang="en">');
      expect(body, path).toContain('<title>Admin | Minders Pay</title>');
      expect(body.replaceAll(EMAIL, ''), path).not.toMatch(PORTUGUESE_LETTERS);
    }
  });

  it('the sign-in page and the full page are in English', async () => {
    const g = gate({ maxWorkspaces: 1 });
    for (const path of ['/auth/login', '/auth/login?error=domain']) {
      const body = await html(await g.get(path));
      expect(body, path).toContain('<html lang="en">');
      expect(body, path).toContain('<title>Sign in | Minders Pay</title>');
      expect(body, path).not.toMatch(PORTUGUESE_LETTERS);
    }
    g.registry.open(OTHER);
    const full = await g.get('/', { cookie: await signIn(g) });
    expect(full.status).toBe(503);
    const body = await html(full);
    expect(body).toContain('<html lang="en">');
    expect(body).toContain('<title>Demo full | Minders Pay</title>');
    expect(body).toContain('The demo is full');
    expect(body).toContain('Too many people are testing right now. Try again later.');
    expect(body).toContain('<svg class="m-logo"');
    expect(body).not.toMatch(PORTUGUESE_LETTERS);
  });

  it('the live script shows English labels', async () => {
    const g = gate();
    const script = await html(await g.get('/static/js/live.js'));
    for (const label of ["dry_run: 'Dry run'", "sent: 'Sent'", "'Pause'", "'Resume'", "'en-US'"]) {
      expect(script, label).toContain(label);
    }
    expect(script).not.toMatch(PORTUGUESE_LETTERS);
  });

  it('the live filter value for everything is "all", in the page and in the script', async () => {
    const g = gate();
    const page = await html(await g.get('/admin/live', { cookie: await signIn(g) }));
    expect(page).toContain('<option value="all">Everything</option>');
    expect(await html(await g.get('/static/js/live.js'))).toContain("kind === 'all'");
  });

  it('shows the three key statuses in English', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const empty = await html(await g.get('/admin', { cookie }));
    expect(empty).toMatch(/m-admin__pill--no_key">No key</);
    await g.post('/admin/keys', { brazeApiKey: BRAZE_KEY }, { cookie });
    expect(await html(await g.get('/admin', { cookie }))).toMatch(/m-admin__pill--dry_run">Dry run</);
    await g.post('/admin/keys', { brazeApiKey: BRAZE_KEY, sendForReal: 'on' }, { cookie });
    expect(await html(await g.get('/admin', { cookie }))).toMatch(/m-admin__pill--active">Active</);
  });

  it('"Open demo" is a link to the demo that opens in a new tab', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const body = await html(await g.get('/admin', { cookie }));
    const link = /<a [^>]*m-admin-btn--demo[^>]*>/.exec(body)?.[0] ?? '';
    expect(link).toContain('class="m-admin-btn m-admin-btn--demo"');
    expect(link).toContain('href="/"');
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
    expect(link).toContain('aria-label="Open demo (opens in a new tab)"');
    expect(body).toContain('Open demo ↗');
  });

  it('the actions block holds the demo link, the email and a sign-out form, under the tabs', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const body = await html(await g.get('/admin', { cookie }));
    const block = /<div class="m-admin__actions">[\s\S]*?<\/form>/.exec(body)?.[0] ?? '';
    expect(block).toContain('m-admin-btn--demo');
    expect(block).toContain(EMAIL);
    expect(block).toMatch(/<form method="post" action="\/auth\/logout">\s*<button type="submit" class="m-admin-btn m-admin-btn--signout"/);
    expect(body.indexOf('</nav>')).toBeLessThan(body.indexOf('m-admin__actions'));
    expect(body).toContain('<svg class="m-logo"');
    expect(body).toContain('<span class="m-admin__brand-tag">Admin</span>');
    expect(body).not.toContain('m-admin__header');
    expect(body).not.toContain(' style="');
  });

  it('the overview has the "Your demo" card under the numbers, linking to Keys and Live', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const body = await html(await g.get('/admin', { cookie }));
    const intro = /<section class="m-admin__card m-admin__intro">[\s\S]*?<\/section>/.exec(body)?.[0] ?? '';
    expect(intro).toContain('Your demo');
    const text = intro.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
    expect(text).toContain(
      'This panel controls your own copy of the Minders Pay demo. 1) Paste your Amplitude, Braze or AirBridge keys in Keys. 2) Click Open demo and do something, like a Pix. 3) Watch the event arrive in Live.',
    );
    expect(intro).toContain('<a href="/admin/keys">Keys</a>');
    expect(intro).toContain('<a href="/admin/live">Live</a>');
    expect(body.indexOf('Recent events')).toBeLessThan(body.indexOf('m-admin__intro'));
  });
});

describe('sign-in screen', () => {
  it('shows the logo, the explanation, the three steps and the footnote, with the configured domain', async () => {
    const g = gate({ domain: 'example.org' });
    const body = await html(await g.get('/auth/login'));
    const text = body.replace(/<[^>]+>/g, '\n');
    expect(body).toContain('<svg class="m-logo"');
    expect(text).toContain('MINDERS PAY · INTERNAL DEMO');
    expect(body).toMatch(/<h1 class="m-auth__title">Test Amplitude, Braze and AirBridge<\/h1>/);
    expect(text).toContain(
      'This is a demo for Amplitude, Braze and AirBridge. Minders Pay is a pretend digital bank: every screen, click, Pix and card action creates a real tracking event, so you can watch it arrive in your tools.',
    );
    expect(text).toContain('How it works');
    expect(text).toContain('Sign in with your @example.org Google account.');
    expect(text).toContain('Paste your tool keys in the admin panel. They stay in server memory only.');
    expect(text).toContain('Open the demo, make a Pix and watch the event on the Live tab.');
    expect(text).toContain(
      'Only @example.org accounts. Your demo data is private to you and is deleted automatically after a few days without use.',
    );
    expect(body).not.toContain('minders.io');
  });

  it('has its own stylesheet, no inline code, and does not reuse the customer picker styles', async () => {
    const g = gate();
    const body = await html(await g.get('/auth/login'));
    expect(body).toContain('href="/static/styles/auth.css"');
    expect(body).toContain('class="m-auth__card"');
    expect(body).not.toContain('m-login');
    expect(body).not.toContain(' style="');
    expect(body).not.toContain('<script');
    expect((await g.get('/static/styles/auth.css')).status).toBe(200);
  });

  it('shows the local test button in dev mode', async () => {
    const g = gate();
    const body = await html(await g.get('/auth/login'));
    expect(body).toMatch(/<form method="post" action="\/auth\/dev">/);
    expect(body).toContain('Sign in (local test mode)');
    expect(body).not.toContain('Sign in with Google');
  });

  it('shows the refused notice above the button only after a refused sign-in', async () => {
    const g = gate({ domain: 'example.org' });
    const refused = await html(await g.get('/auth/login?error=domain'));
    expect(refused).toMatch(/<p class="m-auth__notice" role="alert">Use your @example\.org account\.<\/p>/);
    expect(refused.indexOf('m-auth__notice')).toBeLessThan(refused.indexOf('m-auth__button'));
    expect(await html(await g.get('/auth/login'))).not.toContain('m-auth__notice');
  });
});

const TAB_PATHS = ['/admin', '/admin/live', '/admin/keys', '/admin/database', '/admin/guide'];
const MESSAGE_PATHS = ['/admin/keys?ok=keys-saved', '/admin/database?error=confirm'];

/** The signed-in HTML of one admin page. */
async function adminPage(path: string, g: Gate = gate()): Promise<string> {
  return html(await g.get(path, { cookie: await signIn(g) }));
}

/** Each form of a page with the submit buttons that belong to it: inside it, or pointing at it with form="id". */
function formsWithButtons(body: string): Array<{ open: string; buttons: string[] }> {
  const submits = body.match(/<button[^>]*type="submit"[^>]*>/g) ?? [];
  return [...body.matchAll(/(<form[^>]*>)([\s\S]*?)<\/form>/g)].map((match) => {
    const open = match[1] ?? '';
    const id = / id="([^"]+)"/.exec(open)?.[1];
    const inside = (match[2] ?? '').match(/<button[^>]*type="submit"[^>]*>/g) ?? [];
    const outside = id ? submits.filter((button) => button.includes(`form="${id}"`)) : [];
    return { open, buttons: [...inside.filter((button) => !/ form="/.test(button)), ...outside] };
  });
}

describe('admin dashboard: one button system', () => {
  it.each([...TAB_PATHS, ...MESSAGE_PATHS])('every button and button-like link on %s has m-admin-btn', async (path) => {
    const body = await adminPage(path);
    const buttons = body.match(/<button[^>]*>/g) ?? [];
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) expect(button).toMatch(/class="m-admin-btn[ "]/);
    const demoLinks = body.match(/<a [^>]*href="\/"[^>]*>/g) ?? [];
    expect(demoLinks.length).toBeGreaterThan(0);
    for (const link of demoLinks) expect(link).toMatch(/class="m-admin-btn[ "]/);
    expect(body).not.toMatch(/class="m-button[ "]/);
  });

  it.each(TAB_PATHS)('every form on %s has a submit button with a busy text', async (path) => {
    const forms = formsWithButtons(await adminPage(path));
    expect(forms.length).toBeGreaterThan(0);
    for (const form of forms) {
      expect(form.buttons.length, form.open).toBeGreaterThan(0);
      for (const button of form.buttons) expect(button, form.open).toMatch(/data-busy-label="[^"]+…"/);
    }
  });
});

describe('admin dashboard: page header and feedback', () => {
  it.each([
    ['/admin', 'Overview', 'Overview'],
    ['/admin/live', 'Live', 'Live events'],
    ['/admin/keys', 'Keys', 'Your keys'],
    ['/admin/database', 'Database', 'Your demo database'],
    ['/admin/guide', 'Guide', 'Guide'],
  ])('%s starts with the eyebrow, the title and one sentence', async (path, tab, title) => {
    const body = await adminPage(path);
    expect(body).toContain(`<p class="m-admin__eyebrow">Admin · ${tab}</p>`);
    expect(body).toContain(`<h1 class="m-admin__title">${title}</h1>`);
    expect(body).toMatch(/<p class="m-admin__lead">[^<]+<\/p>/);
    expect(body.split('<h1').length - 1).toBe(1);
  });

  it('an ok message is a status banner with a check mark and a close button, right under the header', async () => {
    const body = await adminPage('/admin/keys?ok=keys-saved');
    expect(body).toContain('<div class="m-admin__banner m-admin__banner--ok" role="status" data-banner="ok">');
    expect(body).toMatch(/aria-hidden="true">✓<\/span>\s*<p class="m-admin__banner-text">Keys saved\.<\/p>/);
    expect(body).toMatch(/<button[^>]*data-banner-close="true"[^>]*hidden=""[^>]*>\s*Close\s*<\/button>/);
    expect(body.indexOf('m-admin__lead')).toBeLessThan(body.indexOf('m-admin__banner'));
    expect(body.indexOf('m-admin__banner')).toBeLessThan(body.indexOf('m-admin__grid'));
  });

  it('an error message is an alert banner with an exclamation mark', async () => {
    const body = await adminPage('/admin/database?error=confirm');
    expect(body).toContain('<div class="m-admin__banner m-admin__banner--error" role="alert" data-banner="error">');
    expect(body).toMatch(/aria-hidden="true">!<\/span>/);
  });

  it('every admin page loads admin.js with defer, and has no inline script or style', async () => {
    for (const path of TAB_PATHS) {
      const body = await adminPage(path);
      expect(body, path).toMatch(/<script src="\/static\/js\/admin\.js" defer=""><\/script>/);
      expect(body, path).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
      expect(body, path).not.toContain(' style="');
    }
    expect((await gate().get('/static/js/admin.js')).status).toBe(200);
  });

  it('"Delete all keys" and "Clean up idle databases" ask first; "Delete my database" keeps its checkbox', async () => {
    const keys = formsWithButtons(await adminPage('/admin/keys'));
    expect(keys.find((form) => form.open.includes('/admin/keys/delete'))?.open).toMatch(/data-confirm="[^"]+\?[^"]*"/);
    const body = await adminPage('/admin/database');
    const database = formsWithButtons(body);
    expect(database.find((form) => form.open.includes('/cleanup'))?.open).toMatch(/data-confirm="[^"]+\?[^"]*"/);
    expect(database.find((form) => form.open.includes('/database/delete'))?.open).not.toContain('data-confirm');
    expect(body).toContain('<input type="checkbox" name="confirm" value="yes"/>');
  });
});

describe('admin dashboard: the tabs', () => {
  it('overview: a hero card with the send mode and the three vendors, then three number tiles', async () => {
    const body = await adminPage('/admin');
    const hero = /<section class="m-admin__hero"[\s\S]*?<\/section>/.exec(body)?.[0] ?? '';
    expect(hero).toContain('Sending');
    expect(hero).toContain('Dry run only');
    for (const vendor of ['Amplitude', 'Braze', 'AirBridge']) expect(hero).toContain(vendor);
    expect(hero.match(/m-admin__pill--no_key/g)).toHaveLength(3);
    const labels = [...body.matchAll(/<h2 class="m-admin__kpi-label">([^<]+)<\/h2>/g)].map((match) => match[1]);
    expect(labels).toEqual(['Daily AI limit', 'Recent events', 'Last used']);
  });

  it('keys: one fieldset per vendor with its status, and one save form with the same fields as before', async () => {
    const body = await adminPage('/admin/keys');
    const legends = [...body.matchAll(/<fieldset[^>]*>\s*<legend[^>]*>\s*<span[^>]*>([^<]+)<\/span>\s*<span class="m-admin__pill/g)];
    expect(legends.map((match) => match[1])).toEqual(['Amplitude', 'Braze', 'AirBridge']);

    const form = /<form id="keys-form" method="post" action="\/admin\/keys"[^>]*>[\s\S]*?<\/form>/.exec(body)?.[0] ?? '';
    const linked = body.match(/<input[^>]*form="keys-form"[^>]*>/g) ?? [];
    const names = [form, ...linked].join('').match(/name="[^"]+"/g)?.map((name) => name.slice(6, -1));
    expect(names).toEqual([
      'amplitudeApiKey',
      'amplitudeAiApiKey',
      'amplitudeServerZone',
      'brazeApiKey',
      'brazeEndpoint',
      'airbridgeApiToken',
      'airbridgeAppName',
      'airbridgePackageName',
      'sendForReal',
    ]);
    expect(body.indexOf('airbridgePackageName')).toBeLessThan(body.indexOf('Save keys'));
    expect(body.indexOf('Save keys')).toBeLessThan(body.indexOf('Delete all keys'));
  });

  it('keys: the AI key field says it can stay empty', async () => {
    const body = await adminPage('/admin/keys');
    const field = /<label class="m-admin__field"><span>Amplitude AI: key<\/span>[\s\S]*?<\/label>/.exec(body)?.[0] ?? '';
    expect(field).toContain('Optional. Leave empty to send agent events to the same project as product events (recommended).');
    expect(body.split('Leave empty to send agent events').length - 1).toBe(1);
  });

  it('guide: says when the text of a conversation is sent', async () => {
    const body = await adminPage('/admin/guide');
    expect(body).toContain('The text is sent only with &quot;Send for real&quot; on');
    expect(body).not.toContain('never the text');
  });

  it('database: a status line, then three action cards', async () => {
    const g = gate();
    const empty = await adminPage('/admin/database', g);
    expect(empty).toContain('Not created yet');
    expect(empty.match(/<section class="m-admin__card m-admin__action-card/g)).toHaveLength(3);
    g.registry.open(EMAIL);
    expect(await adminPage('/admin/database', g)).toContain('Last used:');
  });

  it('live: a connection chip, and an empty state with a button to the demo', async () => {
    const body = await adminPage('/admin/live');
    expect(body).toMatch(/<p class="m-admin__conn" id="live-status" role="status" aria-live="polite" data-state="connecting">/);
    expect(body).toMatch(/<ol class="m-admin__live-list" id="live-list" aria-label="Events"><\/ol><div class="m-admin__empty">/);
    const empty = /<div class="m-admin__empty">[\s\S]*?<\/div>/.exec(body)?.[0] ?? '';
    expect(empty).toMatch(/<a class="m-admin-btn m-admin-btn--primary" href="\/" target="_blank"/);
    expect(empty).toContain('Open demo ↗');
  });

  it('the live script colours the connection chip and highlights a new row', async () => {
    const script = await html(await gate().get('/static/js/live.js'));
    for (const text of ["'connected'", "'reconnecting'", "'closed'", 'm-admin__live-row--new', 'm-admin__live-prop']) {
      expect(script, text).toContain(text);
    }
  });

  it('guide: four destination cards, and a table that scrolls inside its card', async () => {
    const body = await adminPage('/admin/guide');
    const cards = [...body.matchAll(/<article class="m-admin__card m-admin__destination[^"]*">\s*<h2[^>]*>([^<]+)<\/h2>/g)];
    expect(cards.map((match) => match[1])).toEqual(['Amplitude', 'Braze', 'AirBridge', 'Amplitude AI']);
    expect(body).toContain('<div class="m-admin__table-wrap" role="region" aria-label="Tracked events table" tabindex="0">');
    expect(body).toContain('<td class="m-admin__yes">✓</td>');
    expect(body).toContain('<td class="m-admin__no">—</td>');
  });
});

describe('the old Portuguese paths are gone', () => {
  it('answer 404 with no redirect: a demo page, an admin page and a form post', async () => {
    const g = gate();
    const cookie = await signIn(g);
    const answers = {
      'GET demo': await g.get('/extrato', { cookie }), // old path
      'GET admin': await g.get('/admin/ao-vivo', { cookie }), // old path
      'POST demo': await g.post('/sair', {}, { cookie }), // old path
    };
    for (const [name, response] of Object.entries(answers)) {
      expect(response.status, name).toBe(404);
      expect(response.headers.get('location'), name).toBeNull();
    }
  });
});
