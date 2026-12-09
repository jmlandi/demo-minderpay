/**
 * What it is: "unit of work" contract — runs a block of operations atomically.
 * Why it exists: moving money touches two tables (account balance + statement line).
 *   Either both writes happen, or neither. The service asks "do this atomically"
 *   without knowing that, underneath, it's an SQL transaction.
 * Used by: LedgerService and PixService; implemented by SqliteUnitOfWork and by the test fake.
 */
export interface IUnitOfWork {
  /** Runs `work` atomically: if it throws, everything written inside is undone. */
  run<T>(work: () => T): T;
}
