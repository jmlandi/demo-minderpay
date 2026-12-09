/**
 * What it is: customer repository in SQLite.
 * Why it exists: isolates the SQL; the rest of the app doesn't know the database is SQLite.
 *   There are no business rules here — only translation between table row and entity (the "S" in SOLID).
 * Used by: CustomerService (via the ICustomerRepository interface), wired in container.ts.
 */
import type { DatabaseConnection } from '../../database/connection.ts';
import { Customer } from '../../domain/entities/Customer.ts';
import type { CustomerType } from '../../domain/enums.ts';
import { Document } from '../../domain/value-objects/Document.ts';
import type { ICustomerRepository } from '../interfaces/ICustomerRepository.ts';
import { offsetOf, type Page, type PageRequest } from '../interfaces/Pagination.ts';

/** Exact shape of a row of the `customers` table (snake_case names, as in SQL). */
interface CustomerRow {
  id: string;
  type: CustomerType;
  name: string;
  document: string;
  email: string;
  phone: string;
  created_at: string;
  updated_at: string;
}

export class SqliteCustomerRepository implements ICustomerRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Finds a customer by id; returns null if it doesn't exist. */
  findById(id: string): Customer | null {
    const row = this.db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as CustomerRow | undefined;
    return row ? toEntity(row) : null;
  }

  /** Finds by document (digits only) — used to prevent a duplicate CPF/CNPJ. */
  findByDocument(document: string): Customer | null {
    const row = this.db.prepare('SELECT * FROM customers WHERE document = ?').get(document) as
      | CustomerRow
      | undefined;
    return row ? toEntity(row) : null;
  }

  /** Paginated list, from newest to oldest. */
  list(page: PageRequest): Page<Customer> {
    const rows = this.db
      .prepare('SELECT * FROM customers ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(page.limit, offsetOf(page)) as CustomerRow[];
    const total = this.db.prepare('SELECT COUNT(*) FROM customers').pluck().get() as number;
    return { items: rows.map(toEntity), total };
  }

  /** Stores a new customer. */
  insert(customer: Customer): void {
    this.db
      .prepare(
        `INSERT INTO customers (id, type, name, document, email, phone, created_at, updated_at)
         VALUES (@id, @type, @name, @document, @email, @phone, @created_at, @updated_at)`,
      )
      .run(toRow(customer));
  }

  /** Saves the changes of an existing customer. */
  update(customer: Customer): void {
    this.db
      .prepare(
        `UPDATE customers SET name = @name, email = @email, phone = @phone, updated_at = @updated_at
         WHERE id = @id`,
      )
      .run(toRow(customer));
  }

  /** Removes the customer (the service has already checked this is allowed). */
  delete(id: string): void {
    this.db.prepare('DELETE FROM customers WHERE id = ?').run(id);
  }
}

function toEntity(row: CustomerRow): Customer {
  return Customer.restore({
    id: row.id,
    type: row.type,
    name: row.name,
    document: Document.create(row.document, row.type),
    email: row.email,
    phone: row.phone,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function toRow(customer: Customer): CustomerRow {
  return {
    id: customer.id,
    type: customer.type,
    name: customer.name,
    document: customer.document.value,
    email: customer.email,
    phone: customer.phone,
    created_at: customer.createdAt,
    updated_at: customer.updatedAt,
  };
}
