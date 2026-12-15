/**
 * What it is: integration tests of the web gate: sign-in with Google (fake Google), sessions, workspaces, CSRF,
 *   host names, cookies, the workspace cap, and the rule that no email reaches a log line.
 * Why it exists: this is the only door to the web demo. Each rule of decision 152 is checked through app.request.
 * Used by: `npm test`. Uses a temporary folder for the workspace files and a fake token endpoint. No network.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGatedApp } from '../../src/auth/gatedApp.ts';
import { GoogleOidcClient } from '../../src/auth/GoogleOidcClient.ts';
import { SessionStore } from '../../src/auth/SessionStore.ts';
import { createQuoteSource } from '../../src/quotes/createQuoteSource.ts';
import { AnalyticsHub } from '../../src/workspaces/AnalyticsHub.ts';
import { AdminService } from '../../src/admin/AdminService.ts';
import { createWorkspaceApp } from '../../src/workspaces/workspaceApp.ts';
import { QuotaBook } from '../../src/agents/QuotaBook.ts';
import { WorkspaceRegistry } from '../../src/workspaces/WorkspaceRegistry.ts';

const CLIENT_ID = 'client-id.apps.googleusercontent.com';
const WEB_HOST = 'demo-pay.minders.io';
const WEB_URL = `https://${WEB_HOST}`;
const LOCAL_URL = 'http://localhost:3000';
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
const SECRET = 'workspace-secret-for-tests-0123456789';
const MARIA = 'maria@minders.io';
const CALLBACK_FAILED = 'We could not finish signing you in. Go back to the sign-in page and try again.';
const NOW = 1_800_000_000_000;
const AGENT = {
  mode: 'mock' as const,
  anthropic: { apiKey: '', model: 'claude-haiku-5-5' },
  openai: { apiKey: '', model: 'gpt-4.1-mini' },
};

let dir: string;
let registries: WorkspaceRegistry[] = [];
let logged: unknown[][] = [];
let tokenClaims: Record<string, unknown> = {};
let tokenStatus = 200;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gated-app-'));
  logged = [];
  tokenClaims = {};
  tokenStatus = 200;
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logged.push(args);
  });
});

afterEach(() => {
  for (const registry of registries) registry.closeAll();
  registries = [];
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

/** A fake token endpoint: answers with an ID token built from `tokenClaims` (the signature is not checked). */
function fakeGoogleFetch(): typeof fetch {
  return (async () => {
    if (tokenStatus !== 200) return new Response('invalid_grant', { status: tokenStatus });
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const payload = {
      iss: 'https://accounts.google.com',
      aud: CLIENT_ID,
      exp: NOW / 1000 + 3600,
      email: MARIA,
      email_verified: true,
      hd: 'minders.io',
      ...tokenClaims,
    };
    const idToken = `${encode({ alg: 'RS256' })}.${encode(payload)}.sig`;
    return new Response(JSON.stringify({ id_token: idToken }), { status: 200 });
  }) as unknown as typeof fetch;
}

/** Builds the gate with a real workspace registry in the temporary folder. */
function setup(options: { publicUrl?: string; secure?: boolean; maxWorkspaces?: number; webMode?: boolean } = {}) {
  const publicUrl = options.publicUrl ?? WEB_URL;
  const secure = options.secure ?? true;
  const allowedHosts = [...LOOPBACK, new URL(publicUrl).hostname];
  const sessions = new SessionStore({ now: () => NOW });
  const hub = new AnalyticsHub();
  const registry = new WorkspaceRegistry({
    dir,
    secret: SECRET,
    maxWorkspaces: options.maxWorkspaces,
    now: () => NOW,
    createApp: (db, key) =>
      createWorkspaceApp(db, key, {
        allowedHosts,
        agent: AGENT,
        quoteSource: createQuoteSource('local'),
        hub,
        quotas: new QuotaBook(30),
        secureCookies: secure,
        webMode: options.webMode ?? false,
      }),
    onDelete: (key) => hub.drop(key),
  });
  const admin = new AdminService({ registry, hub, log: () => undefined });
  registries.push(registry);
  const oidc = new GoogleOidcClient({
    clientId: CLIENT_ID,
    clientSecret: 'google-secret-value-for-tests',
    publicUrl,
    allowedDomain: 'minders.io',
    fetch: fakeGoogleFetch(),
    now: () => NOW,
  });
  const app = createGatedApp({
    registry,
    sessions,
    oidc,
    admin,
    dailyLimit: 30,
    allowedHosts,
    secureCookies: secure,
    domain: 'minders.io',
    publicUrl,
  });
  const get = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
    app.request(path, { ...init, headers: { host: new URL(publicUrl).host, ...init.headers } });
  return { app, get, sessions, publicUrl };
}

/** The value of a cookie set by a response, or undefined. */
function cookieValue(response: Response, name: string): string | undefined {
  const line = response.headers.getSetCookie().find((entry) => entry.startsWith(`${name}=`));
  return line?.slice(name.length + 1).split(';')[0];
}

/** The Set-Cookie line of a cookie (all its attributes), or undefined. */
function cookieLine(response: Response, name: string): string | undefined {
  return response.headers.getSetCookie().find((entry) => entry.startsWith(`${name}=`));
}

/** Runs Google's sign-in start and the callback with a fake token for the given claims. */
async function signIn(gate: ReturnType<typeof setup>, claims: Record<string, unknown> = {}) {
  const start = await gate.get('/auth/start');
  const location = new URL(start.headers.get('location') ?? '');
  tokenClaims = { nonce: location.searchParams.get('nonce'), ...claims };
  const stateCookie = cookieValue(start, 'mp_oauth_state') ?? '';
  const state = location.searchParams.get('state') ?? '';
  const callback = await gate.get(`/auth/callback?state=${state}&code=code-from-google`, {
    headers: { cookie: `mp_oauth_state=${stateCookie}` },
  });
  return { start, callback, state, stateCookie };
}

describe('gate: no session', () => {
  it('sends a browser page request to the sign-in screen', async () => {
    const gate = setup();
    const response = await gate.get('/', { headers: { accept: 'text/html' } });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/auth/login');
  });

  it('answers an API request with 401 JSON', async () => {
    const gate = setup();
    const response = await gate.get('/api/health', { headers: { accept: 'application/json' } });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
  });

  it('shows the sign-in screen with one button', async () => {
    const gate = setup();
    const html = await (await gate.get('/auth/login')).text();
    expect(html).toContain('Sign in with Google');
    expect(html).toContain('href="/auth/start"');
    expect(html).not.toContain(MARIA);
  });

  it('shows the domain hint after a refused sign-in', async () => {
    const gate = setup();
    const html = await (await gate.get('/auth/login?error=domain')).text();
    expect(html).toContain('Use your @minders.io account.');
  });

  it('serves the stylesheets to the sign-in screen', async () => {
    const gate = setup();
    const response = await gate.get('/static/styles/base.css');
    expect(response.status).toBe(200);
  });

  it('answers 403 to an unknown host name', async () => {
    const gate = setup();
    const response = await gate.get('/auth/login', { headers: { host: 'attacker.example' } });
    expect(response.status).toBe(403);
  });
});

describe('gate: /healthz', () => {
  it('answers 200 "ok" to a signed-out request, with no sign-in', async () => {
    const gate = setup();
    const response = await gate.get('/healthz', { headers: { host: WEB_HOST } });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('ok');
  });

  it('answers 403 to a wrong Host name', async () => {
    const gate = setup();
    const response = await gate.get('/healthz', { headers: { host: 'attacker.example' } });
    expect(response.status).toBe(403);
  });
});

describe('gate: sign-in flow', () => {
  it('start sets the state cookie and sends the browser to Google', async () => {
    const gate = setup();
    const start = await gate.get('/auth/start');
    expect(start.status).toBe(302);
    expect(start.headers.get('location')).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
    const line = cookieLine(start, 'mp_oauth_state') ?? '';
    expect(line).toContain('HttpOnly');
    expect(line).toContain('Secure');
    expect(line).toContain('SameSite=Lax');
    expect(line).toContain('Path=/auth');
    expect(line).toContain('Max-Age=600');
  });

  it('a good callback starts a session, sends the browser to the admin panel, and the workspace answers', async () => {
    const gate = setup();
    const { callback } = await signIn(gate);
    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe('/admin');
    const auth = cookieLine(callback, 'mp_auth') ?? '';
    expect(auth).toContain('HttpOnly');
    expect(auth).toContain('Secure');
    expect(auth).toContain('SameSite=Lax');
    expect(auth).toContain('Path=/');
    expect(auth).toContain('Max-Age=43200');

    const sessionId = cookieValue(callback, 'mp_auth') ?? '';
    const panel = await gate.get('/admin', { headers: { cookie: `mp_auth=${sessionId}`, accept: 'text/html' } });
    expect(panel.status).toBe(200);

    const home = await gate.get('/', { headers: { cookie: `mp_auth=${sessionId}`, accept: 'text/html' } });
    expect(home.status).toBe(302);
    expect(home.headers.get('location')).toBe('/sign-in');

    const login = await gate.get('/sign-in', { headers: { cookie: `mp_auth=${sessionId}` } });
    expect(login.status).toBe(200);
  });

  it('answers 400 when the state is missing from the cookie', async () => {
    const gate = setup();
    const start = await gate.get('/auth/start');
    const state = new URL(start.headers.get('location') ?? '').searchParams.get('state');
    const response = await gate.get(`/auth/callback?state=${state}&code=x`);
    expect(response.status).toBe(400);
    expect(await response.text()).toBe(CALLBACK_FAILED);
    expect(response.headers.get('set-cookie')).not.toContain('mp_auth=');
  });

  it('answers 400 when the state in the query differs from the cookie', async () => {
    const gate = setup();
    const start = await gate.get('/auth/start');
    const state = new URL(start.headers.get('location') ?? '').searchParams.get('state');
    const response = await gate.get(`/auth/callback?state=${state}&code=x`, {
      headers: { cookie: 'mp_oauth_state=some-other-state' },
    });
    expect(response.status).toBe(400);
  });

  it('answers 400 when the same state is used a second time', async () => {
    const gate = setup();
    const { state, stateCookie, callback } = await signIn(gate);
    expect(callback.status).toBe(302);
    const replay = await gate.get(`/auth/callback?state=${state}&code=code-from-google`, {
      headers: { cookie: `mp_oauth_state=${stateCookie}` },
    });
    expect(replay.status).toBe(400);
    expect(await replay.text()).toBe(CALLBACK_FAILED);
  });

  it('sends a wrong-domain account back to the sign-in screen with the hint', async () => {
    const gate = setup();
    const { callback } = await signIn(gate, { hd: 'gmail.com', email: 'maria@gmail.com' });
    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe('/auth/login?error=domain');
    expect(cookieValue(callback, 'mp_auth')).toBeFalsy();
  });

  it('sends an unverified account back to the sign-in screen with the hint', async () => {
    const gate = setup();
    const { callback } = await signIn(gate, { email_verified: false });
    expect(callback.headers.get('location')).toBe('/auth/login?error=domain');
  });

  it('answers 400 for other refusals, such as a wrong issuer', async () => {
    const gate = setup();
    const { callback } = await signIn(gate, { iss: 'https://evil.example' });
    expect(callback.status).toBe(400);
    expect(await callback.text()).toBe(CALLBACK_FAILED);
    expect(cookieValue(callback, 'mp_auth')).toBeFalsy();
  });

  it('answers 400 when Google does not accept the code', async () => {
    const gate = setup();
    tokenStatus = 400;
    const { callback } = await signIn(gate);
    expect(callback.status).toBe(400);
  });

  it('never writes the email into a log line during the whole flow', async () => {
    const gate = setup();
    const { callback } = await signIn(gate);
    const sessionId = cookieValue(callback, 'mp_auth') ?? '';
    await gate.get('/sign-in', { headers: { cookie: `mp_auth=${sessionId}` } });
    await signIn(gate, { hd: 'gmail.com' });
    const lines = logged.map((args) => args.map(String).join(' '));
    expect(lines).toContain('[auth] sign-in ok');
    expect(lines).toContain('[auth] sign-in refused: wrong_domain');
    expect(lines.join('\n')).not.toContain(MARIA);
  });
});

describe('gate: unexpected errors', () => {
  it('answers 500 with a short English message and no details', async () => {
    const gate = setup();
    const { callback } = await signIn(gate);
    vi.spyOn(AdminService.prototype, 'overview').mockImplementation(() => {
      throw new Error('detail that must not be shown');
    });
    const response = await gate.get('/admin', { headers: { cookie: `mp_auth=${cookieValue(callback, 'mp_auth')}` } });
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('Internal error.');
  });
});

describe('gate: logout and CSRF', () => {
  it('refuses a logout without an Origin header', async () => {
    const gate = setup();
    const response = await gate.get('/auth/logout', { method: 'POST' });
    expect(response.status).toBe(403);
  });

  it('refuses a logout from another site', async () => {
    const gate = setup();
    const response = await gate.get('/auth/logout', { method: 'POST', headers: { origin: 'https://evil.example' } });
    expect(response.status).toBe(403);
  });

  it('refuses a chat vote without our Origin header', async () => {
    const gate = setup();
    const { callback } = await signIn(gate);
    const vote = (origin?: string) =>
      gate.get('/statement/chat/feedback', {
        method: 'POST',
        headers: {
          cookie: `mp_auth=${cookieValue(callback, 'mp_auth')}`,
          'content-type': 'application/x-www-form-urlencoded',
          ...(origin ? { origin } : {}),
        },
        body: 'messageId=00000000-0000-4000-8000-000000000000&value=up',
      });
    expect((await vote()).status).toBe(403);
    expect((await vote('https://evil.example')).status).toBe(403);
  });

  it('a logout from our own site clears the cookies, ends the session and goes to the sign-in screen', async () => {
    const gate = setup();
    const { callback } = await signIn(gate);
    const sessionId = cookieValue(callback, 'mp_auth') ?? '';
    const response = await gate.get('/auth/logout', {
      method: 'POST',
      headers: { origin: WEB_URL, cookie: `mp_auth=${sessionId}; mp_customer=some-customer` },
    });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/auth/login');
    expect(cookieLine(response, 'mp_auth')).toMatch(/Max-Age=0/);
    expect(cookieLine(response, 'mp_customer')).toMatch(/Max-Age=0/);

    const after = await gate.get('/', { headers: { cookie: `mp_auth=${sessionId}`, accept: 'text/html' } });
    expect(after.headers.get('location')).toBe('/auth/login');
  });
});

describe('gate: the /sign-in sign-out form ends the Google session', () => {
  it('shows the panel link and the "Sair da conta" form in web mode', async () => {
    const gate = setup({ webMode: true });
    const { callback } = await signIn(gate);
    const sessionId = cookieValue(callback, 'mp_auth') ?? '';
    const html = await (await gate.get('/sign-in', { headers: { cookie: `mp_auth=${sessionId}` } })).text();
    expect(html).toContain('href="/admin"');
    expect(html).toContain('<form method="post" action="/auth/logout">');
    expect(html).toContain('Sair da conta');
  });

  it('posting that form really ends the session: old cookie, /, /admin, /sign-in and the session store all refuse it', async () => {
    const gate = setup({ webMode: true });
    const { callback } = await signIn(gate);
    const sessionId = cookieValue(callback, 'mp_auth') ?? '';
    expect(gate.sessions.get(sessionId)).not.toBeNull();

    // The browser sends the form POST with its own origin and the session cookie.
    const out = await gate.get('/auth/logout', {
      method: 'POST',
      headers: { origin: WEB_URL, cookie: `mp_auth=${sessionId}` },
    });
    expect(out.status).toBe(302);
    expect(out.headers.get('location')).toBe('/auth/login');
    expect(cookieLine(out, 'mp_auth')).toMatch(/Max-Age=0/);
    expect(gate.sessions.get(sessionId)).toBeNull();

    const cookie = { cookie: `mp_auth=${sessionId}` };
    expect((await gate.get('/', { headers: { ...cookie, accept: 'text/html' } })).headers.get('location')).toBe('/auth/login');
    expect((await gate.get('/admin', { headers: { ...cookie, accept: 'text/html' } })).headers.get('location')).toBe('/auth/login');
    expect((await gate.get('/sign-in', { headers: { ...cookie, accept: 'text/html' } })).headers.get('location')).toBe('/auth/login');
    const api = await gate.get('/api/health', { headers: { ...cookie, accept: 'application/json' } });
    expect(api.status).toBe(401);
  });
});

describe('gate: cookies and workspace cap', () => {
  it('the workspace cookies carry Secure on the https deployment', async () => {
    const gate = setup();
    const { callback } = await signIn(gate);
    const sessionId = cookieValue(callback, 'mp_auth') ?? '';
    const page = await (await gate.get('/sign-in', { headers: { cookie: `mp_auth=${sessionId}` } })).text();
    const customerId = /name="customerId" value="([0-9a-f-]{36})"/.exec(page)?.[1] ?? '';
    expect(customerId).not.toBe('');
    const login = await gate.get('/sign-in', {
      method: 'POST',
      headers: {
        origin: WEB_URL,
        cookie: `mp_auth=${sessionId}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ customerId }),
    });
    expect(login.status).toBe(302);
    expect(cookieLine(login, 'mp_customer')).toContain('Secure');
  });

  it('local-style cookies have no Secure attribute when the gate is not on https', async () => {
    const gate = setup({ publicUrl: LOCAL_URL, secure: false });
    const start = await gate.get('/auth/start');
    expect(cookieLine(start, 'mp_oauth_state')).not.toContain('Secure');
  });

  it('answers 503 with the full page for a new user past the cap', async () => {
    const gate = setup({ maxWorkspaces: 1 });
    const { callback } = await signIn(gate);
    expect(callback.status).toBe(302);
    const firstSession = cookieValue(callback, 'mp_auth') ?? '';
    expect((await gate.get('/sign-in', { headers: { cookie: `mp_auth=${firstSession}` } })).status).toBe(200);

    const second = gate.sessions.create('bia@minders.io');
    const refused = await gate.get('/sign-in', { headers: { cookie: `mp_auth=${second}`, accept: 'text/html' } });
    expect(refused.status).toBe(503);
    expect(await refused.text()).toContain('Too many people are testing right now. Try again later.');
  });
});
