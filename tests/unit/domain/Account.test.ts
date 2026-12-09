/**
 * What it is: tests of the Account entity.
 * Why it exists: ensure the rules — balance never negative, blocking and closing.
 */
import { describe, expect, it } from 'vitest';
import { Account } from '../../../src/domain/entities/Account.ts';
import { BusinessRuleError, InsufficientFundsError } from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';

function newAccount(): Account {
  return Account.open('customer-1', '000001-1');
}

describe('Account', () => {
  it('starts active, at branch 0001 and with a zero balance', () => {
    const account = newAccount();
    expect(account.status).toBe('ACTIVE');
    expect(account.branch).toBe('0001');
    expect(account.balance.cents).toBe(0);
  });

  it("doesn't allow a debit larger than the balance (insufficient balance)", () => {
    const account = newAccount();
    account.credit(Money.fromCents(1000));
    expect(() => account.debit(Money.fromCents(1001))).toThrow(InsufficientFundsError);
    expect(account.balance.cents).toBe(1000);
  });

  it("a blocked account can't send money out, but can be unblocked", () => {
    const account = newAccount();
    account.credit(Money.fromCents(500));
    account.block();
    expect(() => account.debit(Money.fromCents(100))).toThrow(BusinessRuleError);
    account.activate();
    account.debit(Money.fromCents(100));
    expect(account.balance.cents).toBe(400);
  });

  it("only closes with a zero balance and doesn't reopen after being closed", () => {
    const account = newAccount();
    account.credit(Money.fromCents(1));
    expect(() => account.close()).toThrow(BusinessRuleError);
    account.debit(Money.fromCents(1));
    account.close();
    expect(account.status).toBe('CLOSED');
    expect(() => account.activate()).toThrow(BusinessRuleError);
  });
});
