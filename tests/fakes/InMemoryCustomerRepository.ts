/**
 * What it is: "fake" customer repository, kept in an in-memory Map.
 * Why it exists: test CustomerService without a database. It fulfills the same interface as SQLite,
 *   so the service doesn't even notice the swap (the "L" in SOLID — Liskov substitution).
 * Used by: service unit tests.
 */
import type { Customer } from '../../src/domain/entities/Customer.ts';
import type { ICustomerRepository } from '../../src/repositories/interfaces/ICustomerRepository.ts';
import { offsetOf, type Page, type PageRequest } from '../../src/repositories/interfaces/Pagination.ts';

export class InMemoryCustomerRepository implements ICustomerRepository {
  readonly items = new Map<string, Customer>();

  findById(id: string): Customer | null {
    return this.items.get(id) ?? null;
  }

  findByDocument(document: string): Customer | null {
    return [...this.items.values()].find((customer) => customer.document.value === document) ?? null;
  }

  list(page: PageRequest): Page<Customer> {
    const all = [...this.items.values()];
    return { items: all.slice(offsetOf(page), offsetOf(page) + page.limit), total: all.length };
  }

  insert(customer: Customer): void {
    this.items.set(customer.id, customer);
  }

  update(customer: Customer): void {
    this.items.set(customer.id, customer);
  }

  delete(id: string): void {
    this.items.delete(id);
  }
}
