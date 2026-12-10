/**
 * What it is: entry point — reads .env, prepares the database and starts the HTTP server.
 * Why it exists: it's the file `npm run dev` runs.
 *   Hono on Node: https://hono.dev/docs/getting-started/nodejs
 * Used by: you, from the terminal.
 */
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { createAnalyticsWiring } from './analytics/analyticsWiring.ts';
import { loadEnv } from './config/env.ts';
import { allowedHostsFor } from './middlewares/hostGuard.ts';
import { createContainer } from './container.ts';
import { createQuoteSource } from './quotes/createQuoteSource.ts';
import { openDatabase } from './database/connection.ts';
import { runMigrations } from './database/migrate.ts';
import { createWorkspaceApp } from './workspaces/workspaceApp.ts';
import { WorkspaceRegistry } from './workspaces/WorkspaceRegistry.ts';
import { startSweeper } from './workspaces/WorkspaceSweeper.ts';

const env = loadEnv();
const db = openDatabase(env.DATABASE_PATH);
runMigrations(db);

// DRY_RUN=true (default): nothing is sent. DRY_RUN=false: each vendor with a key sends for real.
const analytics = createAnalyticsWiring({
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
// Built once and shared by the main app and every workspace, so both behave the same.
const agent = {
  mode: env.AGENT_MODE,
  anthropic: { apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL },
  openai: { apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL },
};
const quoteSource = createQuoteSource(env.QUOTES_MODE);
const container = createContainer({
  db,
  analytics: analytics.tracker,
  telemetry: analytics.telemetry,
  quoteSource,
  agent,
});
const app = createApp(container, { allowedHosts: allowedHostsFor(env.HOST) });
// Loads the welcome page quotes in the background, so the first sign-in does not wait for the API.
container.services.quotes.warm();

// Per-user workspaces: off unless WORKSPACES_DIR is set. They are built here but not mounted yet (the sign-in comes in a later change).
const workspaces =
  env.WORKSPACES_DIR === ''
    ? null
    : new WorkspaceRegistry({
        dir: env.WORKSPACES_DIR,
        secret: env.WORKSPACE_SECRET,
        createApp: (db) => createWorkspaceApp(db, { allowedHosts: allowedHostsFor(env.HOST), agent, quoteSource }),
      });
const sweeper = workspaces ? startSweeper(workspaces) : null;

const server = serve({ fetch: app.fetch, port: env.PORT, hostname: env.HOST }, (info) => {
  // IPv6 addresses need brackets in a URL.
  const address = info.family === 'IPv6' ? `[${info.address}]` : info.address;
  console.log(`Minders Pay running at http://${address}:${info.port}`);
});

// Send the queued vendor requests before the process stops.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close();
    sweeper?.stop();
    workspaces?.closeAll();
    analytics.shutdown().finally(() => process.exit(0));
  });
}
