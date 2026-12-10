/**
 * What it is: tests of CardService — issuing, blocking, limit and debit/credit purchases.
 */
import { describe, expect, it } from 'vitest';
import { BusinessRuleError, InsufficientFundsError, ValidationError } from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

const coffee = (amountCents: number, installments = 1) => ({
  amount: Money.fromCents(amountCents),
  merchantName: 'Padaria',
  category: 'FOOD' as const,
  installments,
});

describe('CardService', () => {
  it("issues a card with only the last 4 digits and the holder's name", () => {
    const { services, personAccount } = createFakeWorld();
    const card = services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: true, brand: 'VISA' });
    expect(card.last4).toMatch(/^\d{4}$/);
    expect(card.holderName).toBe('ANA');
    expect(JSON.stringify(card)).not.toMatch(/cvv|number/i);
  });

  it('a debit purchase comes out of the balance and shows up in the ledger', () => {
    const { services, personAccount, repositories } = createFakeWorld();
    services.ledger.deposit(personAccount.id, Money.fromCents(5000), 'Depósito', 'deposit-key-1');
    const card = services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: false, brand: 'ELO' });
    const purchase = services.cards.purchase(card.id, coffee(1200), 'purchase-key-1');
    expect(personAccount.balance.cents).toBe(3800);
    expect(repositories.transactions.findById(purchase.transactionId ?? '')?.type).toBe('CARD_PURCHASE');
  });

  it('debit without balance is rejected', () => {
    const { services, personAccount } = createFakeWorld();
    const card = services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: false, brand: 'ELO' });
    expect(() => services.cards.purchase(card.id, coffee(1), 'purchase-key-1')).toThrow(InsufficientFundsError);
  });

  it("a credit purchase uses the limit, doesn't touch the balance and can be split", () => {
    const { services, personAccount } = createFakeWorld();
    const card = services.cards.issue({
      accountId: personAccount.id,
      kind: 'CREDIT',
      isVirtual: true,
      brand: 'MASTERCARD',
      limitCents: 10_000,
    });
    services.cards.purchase(card.id, coffee(6000, 3), 'purchase-key-1');
    expect(card.availableLimit()?.cents).toBe(4000);
    expect(personAccount.balance.cents).toBe(0);
    expect(() => services.cards.purchase(card.id, coffee(4001), 'purchase-key-2')).toThrow(BusinessRuleError);
  });

  it("an idempotent purchase doesn't use the limit twice", () => {
    const { services, personAccount } = createFakeWorld();
    const card = services.cards.issue({
      accountId: personAccount.id,
      kind: 'CREDIT',
      isVirtual: true,
      brand: 'MASTERCARD',
      limitCents: 10_000,
    });
    const first = services.cards.purchase(card.id, coffee(1000), 'purchase-key-1');
    const second = services.cards.purchase(card.id, coffee(1000), 'purchase-key-1');
    expect(second.id).toBe(first.id);
    expect(card.availableLimit()?.cents).toBe(9000);
  });

  it("a blocked card doesn't buy; debit doesn't split; the limit doesn't go below what's used", () => {
    const { services, personAccount } = createFakeWorld();
    const debit = services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: true, brand: 'VISA' });
    expect(() => services.cards.purchase(debit.id, coffee(100, 2), 'purchase-key-1')).toThrow(ValidationError);
    services.cards.update(debit.id, { status: 'BLOCKED' });
    expect(() => services.cards.purchase(debit.id, coffee(100), 'purchase-key-2')).toThrow(BusinessRuleError);

    const credit = services.cards.issue({
      accountId: personAccount.id,
      kind: 'CREDIT',
      isVirtual: true,
      brand: 'VISA',
      limitCents: 5000,
    });
    services.cards.purchase(credit.id, coffee(3000), 'purchase-key-3');
    expect(() => services.cards.update(credit.id, { limitCents: 2999 })).toThrow(BusinessRuleError);
  });

  it.each(['DEBIT', 'CREDIT'] as const)('a blocked or closed account makes no %s purchase', (kind) => {
    const { services, personAccount, repositories } = createFakeWorld();
    const card = services.cards.issue({
      accountId: personAccount.id,
      kind,
      isVirtual: true,
      brand: 'VISA',
      limitCents: kind === 'CREDIT' ? 10_000 : undefined,
    });
    const notActive = expect.objectContaining({ code: 'ACCOUNT_NOT_ACTIVE' });

    personAccount.block();
    expect(() => services.cards.purchase(card.id, coffee(100), 'purchase-key-1')).toThrow(notActive);
    personAccount.close();
    expect(() => services.cards.purchase(card.id, coffee(100), 'purchase-key-2')).toThrow(notActive);

    expect(repositories.cardPurchases.listByCard(card.id)).toHaveLength(0);
    if (kind === 'CREDIT') expect(card.availableLimit()?.cents).toBe(10_000);
  });

  it('a purchase made before the block can still be replayed', () => {
    const { services, personAccount } = createFakeWorld();
    const card = services.cards.issue({
      accountId: personAccount.id,
      kind: 'CREDIT',
      isVirtual: true,
      brand: 'VISA',
      limitCents: 10_000,
    });
    const first = services.cards.purchase(card.id, coffee(1000), 'purchase-key-1');
    personAccount.block();
    expect(services.cards.purchase(card.id, coffee(1000), 'purchase-key-1').id).toBe(first.id);
  });

  it('canceled is permanent', () => {
    const { services, personAccount } = createFakeWorld();
    const card = services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: true, brand: 'VISA' });
    services.cards.cancel(card.id);
    expect(() => services.cards.update(card.id, { status: 'ACTIVE' })).toThrow(BusinessRuleError);
  });
});
