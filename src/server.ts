/**
 * What it is: entry point — reads .env, prepares the database and starts the HTTP server.
 * Why it exists: it's the file `npm run dev` runs.
 *   Hono on Node: https://hono.dev/docs/getting-started/nodejs
 *   Two modes: local (no sign-in setting: the app as before, one database) and web (GOOGLE_CLIENT_ID or DEV_LOGIN_EMAIL set:
 *   sign-in, one workspace per user, the admin panel at /admin, DATABASE_PATH is not opened).
 * Used by: you, from the terminal.
 */
import { serve } from '@hono/node-server';
import type { Hono } from 'hono';
import { createApp } from './app.ts';
import { AdminService } from './admin/AdminService.ts';
import { createAnalyticsWiring } from './analytics/analyticsWiring.ts';
import { GoogleOidcClient } from './auth/GoogleOidcClient.ts';
import { createGatedApp } from './auth/gatedApp.ts';
import { SessionStore } from './auth/SessionStore.ts';
import { isHttpsUrl, loadEnv } from './config/env.ts';
import { allowedHostsFor } from './middlewares/hostGuard.ts';
import { createContainer } from './container.ts';
import { createQuoteSource } from './quotes/createQuoteSource.ts';
import { openDatabase } from './database/connection.ts';
import { runMigrations } from './database/migrate.ts';
import { AnalyticsHub } from './workspaces/AnalyticsHub.ts';
import { WorkspaceAnalytics } from './workspaces/WorkspaceAnalytics.ts';
import { createWorkspaceApp } from './workspaces/workspaceApp.ts';
import { QuotaBook } from './agents/QuotaBook.ts';
import { WorkspaceRegistry } from './workspaces/WorkspaceRegistry.ts';
import { startSweeper } from './workspaces/WorkspaceSweeper.ts';

const env = loadEnv();
// Web mode: Google sign-in, or the local test sign-in (DEV_LOGIN_EMAIL, loopback only, never with Google).
const webMode = env.GOOGLE_CLIENT_ID !== '' || env.DEV_LOGIN_EMAIL !== '';
const allowedHosts = allowedHostsFor(env.HOST, env.PUBLIC_URL);
// True on the https deployment: the cookies then carry the Secure attribute.
const secureCookies = isHttpsUrl(env.PUBLIC_URL);
// Built once and shared by the main app and every workspace, so both behave the same.
const agent = {
  mode: env.AGENT_MODE,
  anthropic: { apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL },
  openai: { apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL },
};
const quoteSource = createQuoteSource(env.QUOTES_MODE);
// Agent events carry where they came from: the https deployment is "production", anything else "local".
const environment = secureCookies ? 'production' : 'local';
// Per-user analytics keys, in memory only. Shared by every workspace; dropped on sign-out, delete and sweep.
const hub = new AnalyticsHub(() => new WorkspaceAnalytics({ environment }));
// One AI allowance per workspace, kept across resets and deletes (a restart resets it).
const quotas = new QuotaBook(env.AGENT_DAILY_LIMIT);

// Per-user workspaces: off unless WORKSPACES_DIR is set. Web mode always sets it (the settings rule requires it).
const workspaces =
  env.WORKSPACES_DIR === ''
    ? null
    : new WorkspaceRegistry({
        dir: env.WORKSPACES_DIR,
        secret: env.WORKSPACE_SECRET,
        maxWorkspaces: env.MAX_WORKSPACES,
        createApp: (db, key) =>
          createWorkspaceApp(db, key, {
            allowedHosts,
            agent,
            quoteSource,
            hub,
            quotas,
            secureCookies,
            webMode,
          }),
        onDelete: (key) => hub.drop(key),
      });
const sweeper = workspaces ? startSweeper(workspaces) : null;

let app: Hono;
let db: ReturnType<typeof openDatabase> | null = null;
let analytics: ReturnType<typeof createAnalyticsWiring> | null = null;

if (webMode) {
  // Web mode: sign-in in front of one workspace per user. The main database is not opened.
  if (!workspaces) throw new Error('WORKSPACES_DIR is required in web mode');
  // With GOOGLE_CLIENT_ID the Google client is built; without it the local test sign-in is used.
  const oidc =
    env.GOOGLE_CLIENT_ID === ''
      ? undefined
      : new GoogleOidcClient({
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          publicUrl: env.PUBLIC_URL,
          allowedDomain: env.ALLOWED_EMAIL_DOMAIN,
          fetch: globalThis.fetch,
          now: () => Date.now(),
        });
  app = createGatedApp({
    registry: workspaces,
    sessions: new SessionStore(),
    oidc,
    devLoginEmail: env.DEV_LOGIN_EMAIL,
    admin: new AdminService({ registry: workspaces, hub }),
    dailyLimit: env.AGENT_DAILY_LIMIT,
    onSignOut: (email) => hub.drop(workspaces.keyFor(email)),
    allowedHosts,
    secureCookies,
    domain: env.ALLOWED_EMAIL_DOMAIN,
    publicUrl: env.PUBLIC_URL,
  });
} else {
  // Local mode: exactly as before. One database, the main app, and the analytics wiring.
  db = openDatabase(env.DATABASE_PATH);
  runMigrations(db);

  // DRY_RUN=true (default): nothing is sent. DRY_RUN=false: each vendor with a key sends for real.
  analytics = createAnalyticsWiring({
    environment,
    dryRun: env.DRY_RUN,
    debug: env.ANALYTICS_DEBUG,
    amplitude: {
      apiKey: env.AMPLITUDE_API_KEY,
      aiApiKey: env.AMPLITUDE_AI_API_KEY,
      serverZone: env.AMPLITUDE_SERVER_ZONE,
    },
    braze: { apiKey: env.BRAZE_API_KEY, endpoint: env.BRAZE_REST_ENDPOINT },
    airbridge: {
      apiToken: env.AIRBRIDGE_API_TOKEN,
      appName: env.AIRBRIDGE_APP_NAME,
      packageName: env.AIRBRIDGE_PACKAGE_NAME,
    },
  });
  const container = createContainer({
    db,
    analytics: analytics.tracker,
    telemetry: analytics.telemetry,
    quoteSource,
    agent,
  });
  app = createApp(container, { allowedHosts, secureCookies });
  // Loads the welcome page quotes in the background, so the first sign-in does not wait for the API.
  container.services.quotes.warm();
}

const server = serve({ fetch: app.fetch, port: env.PORT, hostname: env.HOST }, (info) => {
  // IPv6 addresses need brackets in a URL.
  const address = info.family === 'IPv6' ? `[${info.address}]` : info.address;
  console.log(`Minders Pay running at http://${address}:${info.port}`);
});

// Send the queued vendor requests before the process stops, and close the files.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close();
    sweeper?.stop();
    workspaces?.closeAll();
    db?.close();
    const flushed = analytics ? analytics.shutdown() : Promise.resolve();
    flushed
      .then(() => hub.shutdownAll())
      .finally(() => process.exit(0));
  });
}
