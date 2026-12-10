/**
 * What it is: tests of the guard clauses in several services (unknown ids, closed accounts,
 * charge terms, customers with account history) and of the filters of the statement search.
 * Why it exists: the main flows are covered by each service's own test file; these cover the rejections.
 */
import { describe, expect, it } from 'vitest';
import { Account } from '../../../src/domain/entities/Account.ts';
import { Customer } from '../../../src/domain/entities/Customer.ts';
import { ConflictError, IdempotencyKeyReusedError, NotFoundError, ValidationError } from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { AccountService } from '../../../src/services/AccountService.ts';
import { CustomerService } from '../../../src/services/CustomerService.ts';
import { FakeTracker } from '../../fakes/FakeTracker.ts';
import { InMemoryAccountRepository } from '../../fakes/InMemoryAccountRepository.ts';
import { InMemoryCustomerRepository } from '../../fakes/InMemoryCustomerRepository.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';
import { OTHER_VALID_CPF, personInput } from '../../fixtures.ts';

/** Runs the action and returns the error it threw, so the test can check its type or code. */
function errorOf(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the action to throw');
}

describe('AccountService: unknown id', () => {
  it('getting an unknown account is a not-found error', () => {
    const service = new AccountService(new InMemoryAccountRepository(), new InMemoryCustomerRepository(), new FakeTracker());
    expect(() => service.getById('conta-inexistente')).toThrow(NotFoundError);
  });
});

describe('CustomerService: deleting a customer with history', () => {
  it('a customer whose account is closed but has history cannot be deleted', () => {
    const accounts = new InMemoryAccountRepository();
    const customers = new InMemoryCustomerRepository();
    const service = new CustomerService(customers, accounts);
    const customer = Customer.create(personInput({ name: 'Ana', document: OTHER_VALID_CPF }));
    customers.insert(customer);
    const account = Account.open(customer.id, '000009-9');
    accounts.insert(account);
    account.close();

    const error = errorOf(() => service.delete(customer.id));
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ code: 'CUSTOMER_HAS_HISTORY' });
  });
});

describe('ChargeService: guards', () => {
  it('getting an unknown charge is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() => services.charges.getById('cobranca-inexistente')).toThrow(NotFoundError);
  });

  it('creating a charge for an unknown account is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() =>
      services.charges.create('conta-inexistente', {
        amountCents: 5000,
        method: 'PIX',
        installments: 1,
        description: 'Café',
      }),
    ).toThrow(NotFoundError);
  });

  it('a closed account cannot create a charge', () => {
    const { services, merchantAccount } = createFakeWorld();
    merchantAccount.close();

    const error = errorOf(() =>
      services.charges.create(merchantAccount.id, { amountCents: 5000, method: 'PIX', installments: 1, description: 'Café' }),
    );
    expect(error).toMatchObject({ code: 'ACCOUNT_CLOSED' });
  });

  it('more installments than the maximum are rejected', () => {
    const { services, merchantAccount } = createFakeWorld();
    const error = errorOf(() =>
      services.charges.create(merchantAccount.id, {
        amountCents: 50_000,
        method: 'CREDIT',
        installments: 13,
        description: 'Mesa',
      }),
    );
    expect(error).toBeInstanceOf(ValidationError);
  });
});

describe('LedgerService and TransactionService: unknown ids', () => {
  it('depositing into an unknown account is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() => services.ledger.deposit('conta-inexistente', Money.fromCents(100), 'Depósito', 'deposito-0001')).toThrow(
      NotFoundError,
    );
  });

  it('reversing an unknown transaction is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() => services.ledger.reverse('transacao-inexistente', 'estorno-0001')).toThrow(NotFoundError);
  });

  it('the statement of an unknown account is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() =>
      services.transactions.statement('conta-inexistente', {}, { page: 1, limit: 10 }),
    ).toThrow(NotFoundError);
  });
});

describe('BalanceInsightsService: statement search filters', () => {
  /** One deposit of 50, one 12 and one 8 card purchase, all in the same account. */
  function fundedWorld() {
    const world = createFakeWorld();
    const { services, personAccount } = world;
    services.ledger.deposit(personAccount.id, Money.fromCents(5000), 'Depósito', 'deposito-busca-1');
    const card = services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: true, brand: 'VISA' });
    services.cards.purchase(card.id, { amount: Money.fromCents(1200), merchantName: 'Padaria', category: 'FOOD', installments: 1 }, 'compra-busca-1');
    services.cards.purchase(card.id, { amount: Money.fromCents(800), merchantName: 'Posto', category: 'TRANSPORT', installments: 1 }, 'compra-busca-2');
    return world;
  }

  const search = (overrides: Record<string, unknown>) => ({ period: 'all', sort: 'recent', limit: 20, ...overrides });

  it('filters by a maximum amount', () => {
    const { services, personAccount } = fundedWorld();
    const result = services.insights.searchTransactions(personAccount.id, search({ maxAmountCents: 1000 }) as never);
    expect(result.count).toBe(1);
    expect(result.totalCents).toBe(800);
  });

  it('filters by a minimum amount', () => {
    const { services, personAccount } = fundedWorld();
    const result = services.insights.searchTransactions(personAccount.id, search({ minAmountCents: 1000 }) as never);
    expect(result.count).toBe(2);
  });

  it('filters by category, transaction type and direction', () => {
    const { services, personAccount } = fundedWorld();
    expect(services.insights.searchTransactions(personAccount.id, search({ category: 'TRANSPORT' }) as never).count).toBe(1);
    expect(services.insights.searchTransactions(personAccount.id, search({ type: 'CARD_PURCHASE' }) as never).count).toBe(2);
    expect(services.insights.searchTransactions(personAccount.id, search({ direction: 'DEBIT' }) as never).count).toBe(2);
  });

  it('filters by text in the merchant name, ignoring case and accents', () => {
    const { services, personAccount } = fundedWorld();
    const result = services.insights.searchTransactions(personAccount.id, search({ text: 'PADARIA' }) as never);
    expect(result.count).toBe(1);
    expect(result.totalCents).toBe(1200);
  });
});

describe('ChargeService: a payment key reused on another charge', () => {
  it('paying a second charge with the key of the first one is rejected', () => {
    const { services, merchantAccount } = createFakeWorld();
    const first = services.charges.create(merchantAccount.id, { amountCents: 5000, method: 'PIX', installments: 1, description: 'Café' });
    const second = services.charges.create(merchantAccount.id, { amountCents: 5000, method: 'PIX', installments: 1, description: 'Pão' });
    services.charges.pay(first.id, 'pagamento-repetido-1');

    expect(() => services.charges.pay(second.id, 'pagamento-repetido-1')).toThrow(IdempotencyKeyReusedError);
  });
});

describe('TransactionService: statement with an end date', () => {
  it('a statement up to a date includes the entries of that period', () => {
    const { services, personAccount } = createFakeWorld();
    services.ledger.deposit(personAccount.id, Money.fromCents(5000), 'Depósito', 'deposito-ate-1');

    const page = services.transactions.list({ accountId: personAccount.id, to: '2099-12-31' }, { page: 1, limit: 10 });
    expect(page.items).toHaveLength(1);
  });
});

describe('TransactionService: statement from a start date', () => {
  it('a statement from a date after the entries leaves them out, and from an earlier date keeps them', () => {
    const { services, personAccount } = createFakeWorld();
    services.ledger.deposit(personAccount.id, Money.fromCents(5000), 'Depósito', 'deposito-desde-1');

    const later = services.transactions.list({ accountId: personAccount.id, from: '2099-01-01' }, { page: 1, limit: 10 });
    const earlier = services.transactions.list({ accountId: personAccount.id, from: '2000-01-01' }, { page: 1, limit: 10 });

    expect(later.items).toHaveLength(0);
    expect(earlier.items).toHaveLength(1);
  });
});
