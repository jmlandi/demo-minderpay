/**
 * What it is: entry point — reads .env, prepares the database and starts the HTTP server.
 * Why it exists: it's the file `npm run dev` runs.
 *   Hono on Node: https://hono.dev/docs/getting-started/nodejs
 * Used by: you, from the terminal.
 */
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadEnv } from './config/env.ts';
import { createContainer } from './container.ts';
import { openDatabase } from './database/connection.ts';
import { runMigrations } from './database/migrate.ts';

const env = loadEnv();
const db = openDatabase(env.DATABASE_PATH);
runMigrations(db);

const container = createContainer({
  db,
  agent: { mode: env.AGENT_MODE, apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL },
});
const app = createApp(container);

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`Minders Pay running at http://localhost:${info.port}`);
});
