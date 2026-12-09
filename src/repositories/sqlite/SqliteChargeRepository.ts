/**
 * What it is: charge repository in SQLite.
 * Why it exists: isolates the SQL; the rest of the app doesn't know the database is SQLite.
 * Used by: ChargeService (via IChargeRepository).
 */
import type { DatabaseConnection } from '../../database/connection.ts';
import { Charge } from '../../domain/entities/Charge.ts';
import type { ChargeMethod, ChargeStatus } from '../../domain/enums.ts';
import { Money } from '../../domain/value-objects/Money.ts';
import type { ChargeFilter, IChargeRepository } from '../interfaces/IChargeRepository.ts';
import { offsetOf, type Page, type PageRequest } from '../interfaces/Pagination.ts';

interface ChargeRow {
  id: string;
  account_id: string;
  amount_cents: number;
  method: ChargeMethod;
  installments: number;
  fee_cents: number;
  net_amount_cents: number;
  status: ChargeStatus;
  description: string;
  paid_at: string | null;
  settlement_transaction_id: string | null;
  fee_transaction_id: string | null;
  created_at: string;
  updated_at: string;
}

const FILTER_WHERE = `WHERE (@accountId IS NULL OR account_id = @accountId)
  AND (@status IS NULL OR status = @status)`;

export class SqliteChargeRepository implements IChargeRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Finds a charge by id. */
  findById(id: string): Charge | null {
    const row = this.db.prepare('SELECT * FROM charges WHERE id = ?').get(id) as ChargeRow | undefined;
    return row ? toEntity(row) : null;
  }

  /** Paginated list, most recent first, with optional account and status filters. */
  list(filter: ChargeFilter, page: PageRequest): Page<Charge> {
    const params = { accountId: filter.accountId ?? null, status: filter.status ?? null };
    const rows = this.db
      .prepare(`SELECT * FROM charges ${FILTER_WHERE} ORDER BY created_at DESC, rowid DESC LIMIT @limit OFFSET @offset`)
      .all({ ...params, limit: page.limit, offset: offsetOf(page) }) as ChargeRow[];
    const total = this.db.prepare(`SELECT COUNT(*) FROM charges ${FILTER_WHERE}`).pluck().get(params) as number;
    return { items: rows.map(toEntity), total };
  }

  /** Stores a new charge. */
  insert(charge: Charge): void {
    this.db
      .prepare(
        `INSERT INTO charges (id, account_id, amount_cents, method, installments, fee_cents, net_amount_cents, status,
           description, paid_at, settlement_transaction_id, fee_transaction_id, created_at, updated_at)
         VALUES (@id, @account_id, @amount_cents, @method, @installments, @fee_cents, @net_amount_cents, @status,
           @description, @paid_at, @settlement_transaction_id, @fee_transaction_id, @created_at, @updated_at)`,
      )
      .run(toRow(charge));
  }

  /** Saves changes (terms, status, payment). */
  update(charge: Charge): void {
    this.db
      .prepare(
        `UPDATE charges SET amount_cents = @amount_cents, method = @method, installments = @installments,
           fee_cents = @fee_cents, net_amount_cents = @net_amount_cents, status = @status, description = @description,
           paid_at = @paid_at, settlement_transaction_id = @settlement_transaction_id,
           fee_transaction_id = @fee_transaction_id, updated_at = @updated_at
         WHERE id = @id`,
      )
      .run(toRow(charge));
  }
}

function toEntity(row: ChargeRow): Charge {
  return Charge.restore({
    id: row.id,
    accountId: row.account_id,
    amount: Money.fromCents(row.amount_cents),
    method: row.method,
    installments: row.installments,
    fee: Money.fromCents(row.fee_cents),
    netAmount: Money.fromCents(row.net_amount_cents),
    status: row.status,
    description: row.description,
    paidAt: row.paid_at,
    settlementTransactionId: row.settlement_transaction_id,
    feeTransactionId: row.fee_transaction_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function toRow(charge: Charge): ChargeRow {
  return {
    id: charge.id,
    account_id: charge.accountId,
    amount_cents: charge.amount.cents,
    method: charge.method,
    installments: charge.installments,
    fee_cents: charge.fee.cents,
    net_amount_cents: charge.netAmount.cents,
    status: charge.status,
    description: charge.description,
    paid_at: charge.paidAt,
    settlement_transaction_id: charge.settlementTransactionId,
    fee_transaction_id: charge.feeTransactionId,
    created_at: charge.createdAt,
    updated_at: charge.updatedAt,
  };
}
