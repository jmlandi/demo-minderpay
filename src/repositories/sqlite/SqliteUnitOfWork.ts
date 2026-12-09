/**
 * What it is: unit of work with an SQLite transaction.
 * Why it exists: implements IUnitOfWork using better-sqlite3's `db.transaction(...)` — everything inside
 *   the function is written together (COMMIT) or undone together (ROLLBACK) on error.
 *   Nested calls become "savepoints", so one atomic service can call another.
 *   Docs: https://github.com/WiseLibs/better-sqlite3/blob/master/docs/api.md#transactionfunction---function
 * Used by: container.ts injects it into the services as IUnitOfWork.
 */
import type { DatabaseConnection } from '../../database/connection.ts';
import type { IUnitOfWork } from '../interfaces/IUnitOfWork.ts';

export class SqliteUnitOfWork implements IUnitOfWork {
  constructor(private readonly db: DatabaseConnection) {}

  /** Runs `work` inside an SQL transaction. */
  run<T>(work: () => T): T {
    return this.db.transaction(work)();
  }
}
