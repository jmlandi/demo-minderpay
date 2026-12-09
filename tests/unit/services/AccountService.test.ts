/**
 * What it is: tests of AccountService with in-memory repositories.
 * Why it exists: validate opening, status change, closing and the analytics event.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Customer } from '../../../src/domain/entities/Customer.ts';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { AccountService } from '../../../src/services/AccountService.ts';
import { FakeTracker } from '../../fakes/FakeTracker.ts';
import { InMemoryAccountRepository } from '../../fakes/InMemoryAccountRepository.ts';
import { InMemoryCustomerRepository } from '../../fakes/InMemoryCustomerRepository.ts';
import { personInput } from '../../fixtures.ts';

describe('AccountService', () => {
  let accounts: InMemoryAccountRepository;
  let customers: InMemoryCustomerRepository;
  let tracker: FakeTracker;
  let service: AccountService;
  let customer: Customer;

  beforeEach(() => {
    accounts = new InMemoryAccountRepository();
    customers = new InMemoryCustomerRepository();
    tracker = new FakeTracker();
    service = new AccountService(accounts, customers, tracker);
    customer = Customer.create(personInput());
    customers.insert(customer);
  });

  it('opens an account with a sequential number and check digit', () => {
    const account = service.open(customer.id);
    expect(account.number).toBe('000001-1');
    expect(account.balance.cents).toBe(0);
  });

  it('fires account_created without personal data', () => {
    const account = service.open(customer.id);
    expect(tracker.events).toEqual([
      { event: 'account_created', properties: { accountId: account.id, customerType: 'PF' } },
    ]);
  });

  it("doesn't open an account for a nonexistent customer", () => {
    expect(() => service.open('nao-existe')).toThrow(NotFoundError);
  });

  it("doesn't open a second account while the first is open", () => {
    service.open(customer.id);
    expect(() => service.open(customer.id)).toThrow(ConflictError);
  });

  it('blocks and unblocks', () => {
    const account = service.open(customer.id);
    expect(service.changeStatus(account.id, 'BLOCKED').status).toBe('BLOCKED');
    expect(service.changeStatus(account.id, 'ACTIVE').status).toBe('ACTIVE');
  });

  it("doesn't close an account with a balance", () => {
    const account = service.open(customer.id);
    account.credit(Money.fromCents(100));
    expect(() => service.close(account.id)).toThrow(BusinessRuleError);
  });

  it('closes a zeroed account and allows opening another afterwards', () => {
    const account = service.open(customer.id);
    expect(service.close(account.id).status).toBe('CLOSED');
    expect(service.open(customer.id).number).toBe('000002-2');
  });
});
