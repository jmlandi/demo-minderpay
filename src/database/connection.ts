/**
 * What it is: opens the SQLite connection and applies the recommended settings.
 * Why it exists: a single point that knows "how to connect"; the rest of the app gets the connection ready.
 * Used by: server.ts, database scripts (reset/seed) and integration tests (in-memory database).
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

/** Connection type, re-exported so other files don't import the library directly. */
export type DatabaseConnection = Database.Database;

/** Special SQLite path for a temporary in-memory database (used in tests). */
export const IN_MEMORY = ':memory:';

/**
 * Opens (or creates) the database file.
 * - WAL: reads don't block writes (better for a web server).
 * - foreign_keys: SQLite only enforces REFERENCES when this is on.
 */
export function openDatabase(path: string): DatabaseConnection {
  if (path !== IN_MEMORY) {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return db;
}
