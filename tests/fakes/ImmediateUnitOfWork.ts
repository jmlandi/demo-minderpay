/**
 * What it is: "fake" unit of work — it just runs the function, without a database transaction.
 * Why it exists: unit tests have no database; real atomicity is tested in integration (SQLite).
 * Used by: service unit tests.
 */
import type { IUnitOfWork } from '../../src/repositories/interfaces/IUnitOfWork.ts';

export class ImmediateUnitOfWork implements IUnitOfWork {
  run<T>(work: () => T): T {
    return work();
  }
}
