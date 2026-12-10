/**
 * What it is: deletes a SQLite database and its side files from disk.
 * Why it exists: WAL mode writes "-wal" and "-shm" files next to the database; deleting only the main file leaves stale data behind.
 * Used by: reset.ts (`npm run db:reset`) and WorkspaceRegistry (reset and delete of a workspace).
 */
import { rmSync } from 'node:fs';

/** Removes the database file and its -wal and -shm side files. Missing files are fine. */
export function deleteDatabaseFiles(path: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    rmSync(`${path}${suffix}`, { force: true });
  }
}
