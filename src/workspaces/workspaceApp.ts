/**
 * What it is: sets up one workspace's database and builds its app, the same way the main server does.
 * Why it exists: the registry only opens files; this module decides what a new workspace contains.
 * Used by: server.ts (passed to WorkspaceRegistry as createApp).
 */
import { createApp } from '../app.ts';
import { SilentTracker } from '../analytics/SilentTracker.ts';
import { createContainer } from '../container.ts';
import type { DatabaseConnection } from '../database/connection.ts';
import { runMigrations } from '../database/migrate.ts';
import { seedDemoData } from '../database/seedDemo.ts';
import type { WorkspaceApp } from './WorkspaceRegistry.ts';

/** Settings the workspace app needs from the server. */
export interface WorkspaceAppOptions {
  allowedHosts: string[];
}

/**
 * Migrates the database, seeds the demo data (only when it is empty), and builds the app.
 * Analytics are silent here: workspace events are not printed or sent.
 */
export function createWorkspaceApp(db: DatabaseConnection, { allowedHosts }: WorkspaceAppOptions): WorkspaceApp {
  runMigrations(db);
  seedDemoData(db, { analytics: new SilentTracker() });
  const container = createContainer({ db, analytics: new SilentTracker() });
  return createApp(container, { allowedHosts });
}
