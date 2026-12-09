/**
 * What it is: contract (interface) of the customer repository.
 * Why it exists: CustomerService depends on this contract, not on SQLite (the "D" in SOLID).
 *   In tests, an in-memory repository fulfills the same contract (the "L" in SOLID).
 *   Repository pattern: https://martinfowler.com/eaaCatalog/repository.html
 * Used by: CustomerService; implemented by SqliteCustomerRepository and by the test fake.
 */
import type { Customer } from '../../domain/entities/Customer.ts';
import type { Page, PageRequest } from './Pagination.ts';

export interface ICustomerRepository {
  findById(id: string): Customer | null;
  findByDocument(document: string): Customer | null;
  list(page: PageRequest): Page<Customer>;
  insert(customer: Customer): void;
  update(customer: Customer): void;
  delete(id: string): void;
}
