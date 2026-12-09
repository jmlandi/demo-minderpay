/**
 * What it is: ledger repository in SQLite.
 * Why it exists: isolates the statement SQL. It only has INSERT and SELECT — the database also has triggers
 *   that refuse UPDATE/DELETE, as a second barrier.
 * Used by: LedgerService and TransactionService (via ITransactionRepository).
 */
import type { DatabaseConnection } from '../../database/connection.ts';
import { Transaction } from '../../domain/entities/Transaction.ts';
import {
  DEFAULT_KIND_BY_TYPE,
  type TransactionCategory,
  type TransactionDirection,
  type TransactionKind,
  type TransactionStatus,
  type TransactionType,
} from '../../domain/enums.ts';
import { Money } from '../../domain/value-objects/Money.ts';
import type { ITransactionRepository, TransactionFilter } from '../interfaces/ITransactionRepository.ts';
import { offsetOf, type Page, type PageRequest } from '../interfaces/Pagination.ts';

interface TransactionRow {
  id: string;
  account_id: string;
  type: TransactionType;
  /** NULL in rows written before migration 005. */
  kind: TransactionKind | null;
  direction: TransactionDirection;
  amount_cents: number;
  balance_after_cents: number;
  status: TransactionStatus;
  category: TransactionCategory;
  description: string;
  counterparty_name: string | null;
  idempotency_key: string | null;
  related_transaction_id: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Base SELECT. The REVERSED status is not stored (the original row never changes):
 * it is computed here, by checking whether a reversal points to the transaction.
 */
const SELECT_TRANSACTION = `
  SELECT t.id, t.account_id, t.type, t.kind, t.direction, t.amount_cents, t.balance_after_cents,
    CASE WHEN EXISTS (
      SELECT 1 FROM transactions r WHERE r.related_transaction_id = t.id AND r.type = 'REVERSAL'
    ) THEN 'REVERSED' ELSE t.status END AS status,
    t.category, t.description, t.counterparty_name, t.idempotency_key, t.related_transaction_id,
    t.created_at, t.updated_at
  FROM transactions t`;

/** Each filter "disappears" when the parameter is NULL, avoiding building SQL by concatenation. */
const FILTER_WHERE = `
  WHERE (@accountId IS NULL OR t.account_id = @accountId)
    AND (@type IS NULL OR t.type = @type)
    AND (@category IS NULL OR t.category = @category)
    AND (@direction IS NULL OR t.direction = @direction)
    AND (@from IS NULL OR t.created_at >= @from)
    AND (@to IS NULL OR t.created_at < @to)`;

export class SqliteTransactionRepository implements ITransactionRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Finds an entry by id. */
  findById(id: string): Transaction | null {
    const row = this.db.prepare(`${SELECT_TRANSACTION} WHERE t.id = ?`).get(id) as TransactionRow | undefined;
    return row ? toEntity(row) : null;
  }

  /** Finds by Idempotency-Key — that's how a repeated request finds the original result. */
  findByIdempotencyKey(key: string): Transaction | null {
    const row = this.db.prepare(`${SELECT_TRANSACTION} WHERE t.idempotency_key = ?`).get(key) as
      | TransactionRow
      | undefined;
    return row ? toEntity(row) : null;
  }

  /** Entry of a type that points to `transactionId` (e.g., the PIX_IN of a PIX_OUT). */
  findRelated(transactionId: string, type: TransactionType): Transaction | null {
    const row = this.db
      .prepare(`${SELECT_TRANSACTION} WHERE t.related_transaction_id = ? AND t.type = ?`)
      .get(transactionId, type) as TransactionRow | undefined;
    return row ? toEntity(row) : null;
  }

  /** Filtered, paginated statement, from newest to oldest. */
  list(filter: TransactionFilter, page: PageRequest): Page<Transaction> {
    const params = {
      accountId: filter.accountId ?? null,
      type: filter.type ?? null,
      category: filter.category ?? null,
      direction: filter.direction ?? null,
      from: filter.from ?? null,
      to: filter.to ?? null,
    };
    const rows = this.db
      .prepare(`${SELECT_TRANSACTION} ${FILTER_WHERE} ORDER BY t.created_at DESC, t.rowid DESC LIMIT @limit OFFSET @offset`)
      .all({ ...params, limit: page.limit, offset: offsetOf(page) }) as TransactionRow[];
    const total = this.db
      .prepare(`SELECT COUNT(*) FROM transactions t ${FILTER_WHERE}`)
      .pluck()
      .get(params) as number;
    return { items: rows.map(toEntity), total };
  }

  /** Appends a line to the ledger. */
  insert(transaction: Transaction): void {
    this.db
      .prepare(
        `INSERT INTO transactions (id, account_id, type, kind, direction, amount_cents, balance_after_cents, status,
           category, description, counterparty_name, idempotency_key, related_transaction_id, created_at, updated_at)
         VALUES (@id, @account_id, @type, @kind, @direction, @amount_cents, @balance_after_cents, @status,
           @category, @description, @counterparty_name, @idempotency_key, @related_transaction_id, @created_at, @updated_at)`,
      )
      .run(toRow(transaction));
  }
}

function toEntity(row: TransactionRow): Transaction {
  return Transaction.restore({
    id: row.id,
    accountId: row.account_id,
    type: row.type,
    kind: row.kind ?? DEFAULT_KIND_BY_TYPE[row.type],
    direction: row.direction,
    amount: Money.fromCents(row.amount_cents),
    balanceAfter: Money.fromCents(row.balance_after_cents),
    status: row.status,
    category: row.category,
    description: row.description,
    counterpartyName: row.counterparty_name,
    idempotencyKey: row.idempotency_key,
    relatedTransactionId: row.related_transaction_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function toRow(transaction: Transaction): TransactionRow {
  return {
    id: transaction.id,
    account_id: transaction.accountId,
    type: transaction.type,
    kind: transaction.kind,
    direction: transaction.direction,
    amount_cents: transaction.amount.cents,
    balance_after_cents: transaction.balanceAfter.cents,
    status: transaction.status,
    category: transaction.category,
    description: transaction.description,
    counterparty_name: transaction.counterpartyName,
    idempotency_key: transaction.idempotencyKey,
    related_transaction_id: transaction.relatedTransactionId,
    created_at: transaction.createdAt,
    updated_at: transaction.updatedAt,
  };
}
