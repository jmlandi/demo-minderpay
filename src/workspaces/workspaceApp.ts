/**
 * What it is: sets up one workspace's database and builds its app, the same way the main server does.
 * Why it exists: the registry only opens files; this module decides what a new workspace contains.
 * Used by: server.ts (passed to WorkspaceRegistry as createApp).
 */
import { createApp } from '../app.ts';
import { SilentTracker } from '../analytics/SilentTracker.ts';
import type { AgentConfig } from '../agents/createLlmClient.ts';
import { createContainer } from '../container.ts';
import type { DatabaseConnection } from '../database/connection.ts';
import { runMigrations } from '../database/migrate.ts';
import { seedDemoData } from '../database/seedDemo.ts';
import type { IQuoteSource } from '../quotes/IQuoteSource.ts';
import type { WorkspaceApp } from './WorkspaceRegistry.ts';

/** Settings the workspace app takes from the server: the same agent config and quote source as the main app. */
export interface WorkspaceAppOptions {
  allowedHosts: string[];
  agent: AgentConfig;
  quoteSource: IQuoteSource;
  /** true on the https web deployment: the workspace's own cookies get the Secure attribute too. */
  secureCookies?: boolean;
}

/**
 * Migrates the database, seeds the demo data (only when it is empty), and builds the app.
 * Analytics are silent and agent telemetry is off here: per-user keys come later (PR C), so nothing is printed or sent.
 */
export function createWorkspaceApp(
  db: DatabaseConnection,
  { allowedHosts, agent, quoteSource, secureCookies = false }: WorkspaceAppOptions,
): WorkspaceApp {
  runMigrations(db);
  seedDemoData(db, { analytics: new SilentTracker() });
  const container = createContainer({ db, analytics: new SilentTracker(), agent, quoteSource });
  return createApp(container, { allowedHosts, secureCookies });
}
