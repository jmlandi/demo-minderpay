/**
 * What it is: tests of CustomerService using in-memory repositories.
 * Why it exists: prove the business rules without a database — and prove that the service
 *   works with any implementation of the interface (Dependency Inversion).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Account } from '../../../src/domain/entities/Account.ts';
import { ConflictError, NotFoundError } from '../../../src/domain/errors.ts';
import { CustomerService } from '../../../src/services/CustomerService.ts';
import { InMemoryAccountRepository } from '../../fakes/InMemoryAccountRepository.ts';
import { InMemoryCustomerRepository } from '../../fakes/InMemoryCustomerRepository.ts';
import { personInput } from '../../fixtures.ts';

describe('CustomerService', () => {
  let customers: InMemoryCustomerRepository;
  let accounts: InMemoryAccountRepository;
  let service: CustomerService;

  beforeEach(() => {
    customers = new InMemoryCustomerRepository();
    accounts = new InMemoryAccountRepository();
    service = new CustomerService(customers, accounts);
  });

  it('registers a customer', () => {
    const customer = service.create(personInput());
    expect(customers.findById(customer.id)?.name).toBe('Ana Teste');
  });

  it("doesn't accept a duplicate document (even with another mask)", () => {
    service.create(personInput());
    expect(() => service.create(personInput({ document: '52998224725' }))).toThrow(ConflictError);
  });

  it('updates only the fields sent', () => {
    const customer = service.create(personInput());
    const updated = service.update(customer.id, { name: 'Ana Nova' });
    expect(updated.name).toBe('Ana Nova');
    expect(updated.email).toBe('ana@example.com');
  });

  it("doesn't delete a customer with an open account", () => {
    const customer = service.create(personInput());
    accounts.insert(Account.open(customer.id, '000001-1'));
    expect(() => service.delete(customer.id)).toThrow(ConflictError);
  });

  it('deletes a customer without accounts', () => {
    const customer = service.create(personInput());
    service.delete(customer.id);
    expect(() => service.getById(customer.id)).toThrow(NotFoundError);
  });
});
