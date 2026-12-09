/**
 * What it is: account repository in SQLite.
 * Why it exists: isolates the SQL; the rest of the app doesn't know the database is SQLite.
 * Used by: AccountService and CustomerService (via the IAccountRepository interface).
 */
import type { DatabaseConnection } from '../../database/connection.ts';
import { Account } from '../../domain/entities/Account.ts';
import type { AccountStatus } from '../../domain/enums.ts';
import { Money } from '../../domain/value-objects/Money.ts';
import type { AccountFilter, IAccountRepository } from '../interfaces/IAccountRepository.ts';
import { offsetOf, type Page, type PageRequest } from '../interfaces/Pagination.ts';

interface AccountRow {
  id: string;
  customer_id: string;
  branch: string;
  number: string;
  status: AccountStatus;
  balance_cents: number;
  created_at: string;
  updated_at: string;
}

export class SqliteAccountRepository implements IAccountRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Finds an account by id; returns null if it doesn't exist. */
  findById(id: string): Account | null {
    const row = this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as AccountRow | undefined;
    return row ? toEntity(row) : null;
  }

  /** All accounts of a customer, from oldest to newest. */
  listByCustomer(customerId: string): Account[] {
    const rows = this.db
      .prepare('SELECT * FROM accounts WHERE customer_id = ? ORDER BY created_at ASC')
      .all(customerId) as AccountRow[];
    return rows.map(toEntity);
  }

  /** Paginated list; the customer filter is optional. */
  list(filter: AccountFilter, page: PageRequest): Page<Account> {
    // `@customerId IS NULL` makes the filter "disappear" when it wasn't given.
    const where = 'WHERE (@customerId IS NULL OR customer_id = @customerId)';
    const params = { customerId: filter.customerId ?? null, limit: page.limit, offset: offsetOf(page) };
    const rows = this.db
      .prepare(`SELECT * FROM accounts ${where} ORDER BY created_at DESC LIMIT @limit OFFSET @offset`)
      .all(params) as AccountRow[];
    const total = this.db
      .prepare(`SELECT COUNT(*) FROM accounts ${where}`)
      .pluck()
      .get({ customerId: params.customerId }) as number;
    return { items: rows.map(toEntity), total };
  }

  /** Total accounts ever created (including closed ones). */
  count(): number {
    return this.db.prepare('SELECT COUNT(*) FROM accounts').pluck().get() as number;
  }

  /** Stores a new account. */
  insert(account: Account): void {
    this.db
      .prepare(
        `INSERT INTO accounts (id, customer_id, branch, number, status, balance_cents, created_at, updated_at)
         VALUES (@id, @customer_id, @branch, @number, @status, @balance_cents, @created_at, @updated_at)`,
      )
      .run(toRow(account));
  }

  /** Saves the updated status and balance. */
  update(account: Account): void {
    this.db
      .prepare(
        `UPDATE accounts SET status = @status, balance_cents = @balance_cents, updated_at = @updated_at
         WHERE id = @id`,
      )
      .run(toRow(account));
  }
}

function toEntity(row: AccountRow): Account {
  return Account.restore({
    id: row.id,
    customerId: row.customer_id,
    branch: row.branch,
    number: row.number,
    status: row.status,
    balance: Money.fromCents(row.balance_cents),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function toRow(account: Account): AccountRow {
  return {
    id: account.id,
    customer_id: account.customerId,
    branch: account.branch,
    number: account.number,
    status: account.status,
    balance_cents: account.balance.cents,
    created_at: account.createdAt,
    updated_at: account.updatedAt,
  };
}
