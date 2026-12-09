/**
 * What it is: ledger queries — an account's statement and transaction search.
 * Why it exists: separates reading (this service) from writing (LedgerService), keeping each one small.
 * Used by: transaction and account (statement) controllers, and the agent (Phase 4).
 */
import type { Transaction } from '../domain/entities/Transaction.ts';
import type { TransactionCategory, TransactionDirection, TransactionType } from '../domain/enums.ts';
import { NotFoundError } from '../domain/errors.ts';
import type { IAccountRepository } from '../repositories/interfaces/IAccountRepository.ts';
import type { ITransactionRepository } from '../repositories/interfaces/ITransactionRepository.ts';
import type { Page, PageRequest } from '../repositories/interfaces/Pagination.ts';

/**
 * Filter dates arrive as days ("2026-12-01") and are interpreted in Brasília time,
 * which has had no daylight saving time since 2019 (fixed UTC-3).
 */
const BRASILIA_UTC_OFFSET = '-03:00';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** Filters as the user gives them (dates as days). */
export interface StatementQuery {
  accountId?: string;
  type?: TransactionType;
  category?: TransactionCategory;
  direction?: TransactionDirection;
  /** First included day (YYYY-MM-DD). */
  from?: string;
  /** Last included day (YYYY-MM-DD). */
  to?: string;
}

export class TransactionService {
  constructor(
    private readonly transactions: ITransactionRepository,
    private readonly accounts: IAccountRepository,
  ) {}

  /** Finds a transaction or throws NotFoundError. */
  getById(id: string): Transaction {
    const transaction = this.transactions.findById(id);
    if (!transaction) throw new NotFoundError('Transação', id);
    return transaction;
  }

  /** Lists transactions of any account with filters (the API's "admin" view). */
  list(query: StatementQuery, page: PageRequest): Page<Transaction> {
    return this.transactions.list(toRepositoryFilter(query), page);
  }

  /** Statement of a specific account (requires the account to exist). */
  statement(accountId: string, query: Omit<StatementQuery, 'accountId'>, page: PageRequest): Page<Transaction> {
    if (!this.accounts.findById(accountId)) throw new NotFoundError('Conta', accountId);
    return this.list({ ...query, accountId }, page);
  }
}

/** Turns "Brasília days" into UTC instants: `from` inclusive, `to` up to the end of the day. */
function toRepositoryFilter(query: StatementQuery) {
  const { from, to, ...rest } = query;
  return {
    ...rest,
    from: from ? startOfDayInBrasilia(from).toISOString() : undefined,
    to: to ? new Date(startOfDayInBrasilia(to).getTime() + ONE_DAY_MS).toISOString() : undefined,
  };
}

function startOfDayInBrasilia(day: string): Date {
  return new Date(`${day}T00:00:00${BRASILIA_UTC_OFFSET}`);
}
