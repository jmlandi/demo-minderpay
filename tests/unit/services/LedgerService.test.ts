/**
 * What it is: tests of LedgerService — the only service that changes balance.
 */
import { describe, expect, it } from 'vitest';
import {
  BusinessRuleError,
  ConflictError,
  IdempotencyKeyReusedError,
  InsufficientFundsError,
} from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

describe('LedgerService', () => {
  it('a deposit credits the account and records the balance after the entry', () => {
    const { services, personAccount } = createFakeWorld();
    const transaction = services.ledger.deposit(personAccount.id, Money.fromCents(5000), 'Depósito', 'key-deposit-1');
    expect(transaction).toMatchObject({ type: 'DEPOSIT', direction: 'CREDIT' });
    expect(transaction.balanceAfter.cents).toBe(5000);
    expect(personAccount.balance.cents).toBe(5000);
  });

  it("a deposit with the same Idempotency-Key doesn't duplicate", () => {
    const { services, personAccount, repositories } = createFakeWorld();
    const first = services.ledger.deposit(personAccount.id, Money.fromCents(5000), 'Depósito', 'key-deposit-1');
    const second = services.ledger.deposit(personAccount.id, Money.fromCents(5000), 'Depósito', 'key-deposit-1');
    expect(second.id).toBe(first.id);
    expect(repositories.transactions.items).toHaveLength(1);
    expect(personAccount.balance.cents).toBe(5000);
  });

  it('the same Idempotency-Key with another amount is a conflict', () => {
    const { services, personAccount } = createFakeWorld();
    services.ledger.deposit(personAccount.id, Money.fromCents(5000), 'Depósito', 'key-deposit-1');
    expect(() =>
      services.ledger.deposit(personAccount.id, Money.fromCents(1), 'Depósito', 'key-deposit-1'),
    ).toThrow(IdempotencyKeyReusedError);
  });

  it('insufficient balance: the debit is rejected and nothing is recorded', () => {
    const { services, personAccount, repositories } = createFakeWorld();
    expect(() =>
      services.ledger.record({
        accountId: personAccount.id,
        type: 'CARD_PURCHASE',
        direction: 'DEBIT',
        amount: Money.fromCents(1),
        category: 'FOOD',
        description: 'Café',
      }),
    ).toThrow(InsufficientFundsError);
    expect(repositories.transactions.items).toHaveLength(0);
  });

  it('a reversal creates the opposite entry, returns the balance and marks the original as REVERSED', () => {
    const { services, personAccount } = createFakeWorld();
    const deposit = services.ledger.deposit(personAccount.id, Money.fromCents(3000), 'Depósito', 'key-deposit-1');
    const reversal = services.ledger.reverse(deposit.id, 'key-reversal-1');
    expect(reversal).toMatchObject({ type: 'REVERSAL', direction: 'DEBIT', relatedTransactionId: deposit.id });
    expect(personAccount.balance.cents).toBe(0);
    expect(services.transactions.getById(deposit.id).status).toBe('REVERSED');
  });

  it("doesn't reverse twice, but repeating the same key returns the same reversal", () => {
    const { services, personAccount } = createFakeWorld();
    const deposit = services.ledger.deposit(personAccount.id, Money.fromCents(3000), 'Depósito', 'key-deposit-1');
    const reversal = services.ledger.reverse(deposit.id, 'key-reversal-1');
    expect(services.ledger.reverse(deposit.id, 'key-reversal-1').id).toBe(reversal.id);
    expect(() => services.ledger.reverse(deposit.id, 'key-reversal-2')).toThrow(ConflictError);
  });

  it("a reversal isn't reversible", () => {
    const { services, personAccount } = createFakeWorld();
    const deposit = services.ledger.deposit(personAccount.id, Money.fromCents(3000), 'Depósito', 'key-deposit-1');
    const reversal = services.ledger.reverse(deposit.id, 'key-reversal-1');
    expect(() => services.ledger.reverse(reversal.id, 'key-reversal-2')).toThrow(BusinessRuleError);
  });
});
