/**
 * What it is: migration runner — applies the .sql files in `migrations/` in order.
 * Why it exists: the database evolves together with the code. Each numbered file runs only once,
 *   and the `schema_migrations` table remembers which ones were applied.
 * Used by: server.ts (on startup), reset.ts and the integration tests.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseConnection } from './connection.ts';

/** Read from the project root, so it works the same with `tsx` and in the build. */
const MIGRATIONS_DIR = join(process.cwd(), 'src', 'database', 'migrations');

/** Applies all pending migrations. Each one runs inside a transaction: all or nothing. */
export function runMigrations(db: DatabaseConnection): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  )`);

  const applied = new Set(
    db.prepare('SELECT name FROM schema_migrations').pluck().all() as string[],
  );
  const pending = readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql') && !applied.has(file))
    .sort();

  const markApplied = db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)');
  for (const file of pending) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      markApplied.run(file, new Date().toISOString());
    })();
  }
  return pending;
}
