/**
 * What it is: sets up one workspace's database and builds its app, the same way the main server does.
 * Why it exists: the registry only opens files; this module decides what a new workspace contains.
 * Used by: server.ts (passed to WorkspaceRegistry as createApp).
 */
import { createApp } from '../app.ts';
import { SilentTracker } from '../analytics/SilentTracker.ts';
import type { AgentConfig } from '../agents/createLlmClient.ts';
import type { QuotaBook } from '../agents/QuotaBook.ts';
import { createContainer } from '../container.ts';
import type { DatabaseConnection } from '../database/connection.ts';
import { runMigrations } from '../database/migrate.ts';
import { seedDemoData } from '../database/seedDemo.ts';
import type { IQuoteSource } from '../quotes/IQuoteSource.ts';
import type { WorkspaceApp } from './WorkspaceRegistry.ts';
import type { AnalyticsHub } from './AnalyticsHub.ts';

/** Settings the workspace app takes from the server: the same agent config and quote source as the main app. */
export interface WorkspaceAppOptions {
  allowedHosts: string[];
  agent: AgentConfig;
  quoteSource: IQuoteSource;
  /** Per-user analytics keys live here (in memory only). */
  hub: AnalyticsHub;
  /** One AI allowance per workspace key (AGENT_DAILY_LIMIT per São Paulo day), kept across resets and deletes. */
  quotas: QuotaBook;
  /** true on the https web deployment: the workspace's own cookies get the Secure attribute too. */
  secureCookies?: boolean;
  /** true in web mode (Google or the local test sign-in): /sign-in shows the panel link and sign-out. */
  webMode?: boolean;
}

/**
 * Migrates the database, seeds the demo data (only when it is empty), and builds the app.
 * Analytics go through the user's own hub entry: nothing is sent until that user saves keys and turns on send-for-real.
 */
export function createWorkspaceApp(
  db: DatabaseConnection,
  key: string,
  { allowedHosts, agent, quoteSource, hub, quotas, secureCookies = false, webMode = false }: WorkspaceAppOptions,
): WorkspaceApp {
  runMigrations(db);
  seedDemoData(db, { analytics: new SilentTracker() });
  const analytics = hub.for(key);
  const container = createContainer({
    db,
    analytics: analytics.tracker,
    agent,
    quoteSource,
    telemetry: analytics.telemetry,
    llmQuota: quotas.for(key),
  });
  container.services.quotes.warm();
  return createApp(container, { allowedHosts, secureCookies, webMode });
}
