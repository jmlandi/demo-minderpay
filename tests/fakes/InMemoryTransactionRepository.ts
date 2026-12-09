/**
 * What it is: in-memory ledger for tests (same contract as SQLite, including the derived REVERSED status).
 * Why it exists: test LedgerService/PixService without a database.
 * Used by: service unit tests.
 */
import { Transaction } from '../../src/domain/entities/Transaction.ts';
import type { TransactionType } from '../../src/domain/enums.ts';
import type {
  ITransactionRepository,
  TransactionFilter,
} from '../../src/repositories/interfaces/ITransactionRepository.ts';
import { offsetOf, type Page, type PageRequest } from '../../src/repositories/interfaces/Pagination.ts';

export class InMemoryTransactionRepository implements ITransactionRepository {
  readonly items: Transaction[] = [];

  findById(id: string): Transaction | null {
    const found = this.items.find((transaction) => transaction.id === id);
    return found ? this.withDerivedStatus(found) : null;
  }

  findByIdempotencyKey(key: string): Transaction | null {
    const found = this.items.find((transaction) => transaction.idempotencyKey === key);
    return found ? this.withDerivedStatus(found) : null;
  }

  findRelated(transactionId: string, type: TransactionType): Transaction | null {
    const found = this.items.find((t) => t.relatedTransactionId === transactionId && t.type === type);
    return found ? this.withDerivedStatus(found) : null;
  }

  list(filter: TransactionFilter, page: PageRequest): Page<Transaction> {
    const matching = this.items
      .filter((t) => !filter.accountId || t.accountId === filter.accountId)
      .filter((t) => !filter.type || t.type === filter.type)
      .filter((t) => !filter.category || t.category === filter.category)
      .filter((t) => !filter.direction || t.direction === filter.direction)
      .filter((t) => !filter.from || t.createdAt >= filter.from)
      .filter((t) => !filter.to || t.createdAt < filter.to)
      .reverse();
    const pageItems = matching.slice(offsetOf(page), offsetOf(page) + page.limit);
    return { items: pageItems.map((t) => this.withDerivedStatus(t)), total: matching.length };
  }

  insert(transaction: Transaction): void {
    this.items.push(transaction);
  }

  /** Same as SQLite: if a reversal points to the transaction, it shows up as REVERSED. */
  private withDerivedStatus(transaction: Transaction): Transaction {
    const reversed = this.items.some((t) => t.type === 'REVERSAL' && t.relatedTransactionId === transaction.id);
    if (!reversed) return transaction;
    return Transaction.restore({ ...transaction.toJSON(), amount: transaction.amount, balanceAfter: transaction.balanceAfter, status: 'REVERSED' });
  }
}
