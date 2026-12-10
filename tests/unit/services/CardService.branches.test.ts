/**
 * What it is: tests of the less common CardService paths (unknown ids, closed or blocked accounts,
 * credit cards without a limit, replayed purchases with a different request, and analytics events).
 * Why it exists: the main card rules are covered in CardService.test.ts; these cover the remaining branches.
 */
import { describe, expect, it } from 'vitest';
import {
  BusinessRuleError,
  ConflictError,
  DomainError,
  IdempotencyKeyReusedError,
  NotFoundError,
  ValidationError,
} from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

const coffee = (amountCents: number, installments = 1) => ({
  amount: Money.fromCents(amountCents),
  merchantName: 'Padaria',
  category: 'FOOD' as const,
  installments,
});

/** Runs the action and returns the error it threw, so the test can check its type or code. */
function errorOf(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the action to throw');
}

describe('CardService: unknown ids', () => {
  it('getting an unknown card is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() => services.cards.getById('cartao-inexistente')).toThrow(NotFoundError);
  });

  it('listing purchases of an unknown card is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() => services.cards.listPurchases('cartao-inexistente')).toThrow(NotFoundError);
  });

  it('updating, cancelling and buying with an unknown card are not-found errors', () => {
    const { services } = createFakeWorld();
    expect(() => services.cards.update('cartao-inexistente', { status: 'BLOCKED' })).toThrow(NotFoundError);
    expect(() => services.cards.cancel('cartao-inexistente')).toThrow(NotFoundError);
    expect(() => services.cards.purchase('cartao-inexistente', coffee(100), 'chave-cartao-01')).toThrow(NotFoundError);
  });

  it('issuing a card for an unknown account is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() =>
      services.cards.issue({ accountId: 'conta-inexistente', kind: 'DEBIT', isVirtual: true, brand: 'VISA' }),
    ).toThrow(NotFoundError);
  });
});

describe('CardService: account state', () => {
  it('a closed account cannot get a new card', () => {
    const { services, personAccount } = createFakeWorld();
    personAccount.close();

    const error = errorOf(() =>
      services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: true, brand: 'VISA' }),
    );
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code: 'ACCOUNT_CLOSED' });
  });

  it('a blocked account cannot make a purchase, even with an active card', () => {
    const { services, personAccount } = createFakeWorld();
    services.ledger.deposit(personAccount.id, Money.fromCents(5000), 'Depósito', 'deposit-blocked-1');
    const card = services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: false, brand: 'ELO' });
    personAccount.block();

    const error = errorOf(() => services.cards.purchase(card.id, coffee(1200), 'purchase-blocked-1'));
    expect(error).toMatchObject({ code: 'ACCOUNT_NOT_ACTIVE' });
    expect(personAccount.balance.cents).toBe(5000);
  });
});

describe('CardService: issuing and card rules', () => {
  it('a credit card needs a limit', () => {
    const { services, personAccount } = createFakeWorld();
    expect(() =>
      services.cards.issue({ accountId: personAccount.id, kind: 'CREDIT', isVirtual: true, brand: 'VISA' }),
    ).toThrow(ValidationError);
  });

  it('a credit card keeps the limit it was issued with', () => {
    const { services, personAccount } = createFakeWorld();
    const card = services.cards.issue({
      accountId: personAccount.id,
      kind: 'CREDIT',
      isVirtual: true,
      brand: 'VISA',
      limitCents: 300_000,
    });
    expect(card.limit?.cents).toBe(300_000);
  });

  it('a debit card cannot have its limit changed', () => {
    const { services, personAccount } = createFakeWorld();
    const card = services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: true, brand: 'VISA' });

    const error = errorOf(() => services.cards.update(card.id, { limitCents: 50_000 }));
    expect(error).toMatchObject({ code: 'CARD_HAS_NO_LIMIT' });
  });

  it('a debit purchase cannot be split into installments', () => {
    const { services, personAccount } = createFakeWorld();
    services.ledger.deposit(personAccount.id, Money.fromCents(5000), 'Depósito', 'deposit-split-1');
    const card = services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: false, brand: 'ELO' });

    const error = errorOf(() => services.cards.purchase(card.id, coffee(1200, 3), 'purchase-split-1'));
    expect(error).toBeInstanceOf(ValidationError);
    expect(personAccount.balance.cents).toBe(5000);
  });

  it('reusing a purchase key with a different amount is rejected', () => {
    const { services, personAccount } = createFakeWorld();
    services.ledger.deposit(personAccount.id, Money.fromCents(5000), 'Depósito', 'deposit-reuse-1');
    const card = services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: false, brand: 'ELO' });
    services.cards.purchase(card.id, coffee(1200), 'purchase-reuse-1');

    const error = errorOf(() => services.cards.purchase(card.id, coffee(999), 'purchase-reuse-1'));
    expect(error).toBeInstanceOf(IdempotencyKeyReusedError);
    expect(error).toBeInstanceOf(ConflictError);
    expect(personAccount.balance.cents).toBe(3800);
  });
});

describe('CardService: analytics events', () => {
  it('blocking, cancelling and changing the limit each record their own event', () => {
    const { services, personAccount, tracker } = createFakeWorld();
    const card = services.cards.issue({
      accountId: personAccount.id,
      kind: 'CREDIT',
      isVirtual: true,
      brand: 'VISA',
      limitCents: 100_000,
    });

    services.cards.update(card.id, { status: 'BLOCKED' });
    services.cards.update(card.id, { limitCents: 80_000 });
    services.cards.cancel(card.id);

    const names = tracker.events.map((entry) => entry.event);
    expect(names.filter((name) => name === 'card_status_changed')).toHaveLength(2);
    expect(names).toContain('card_limit_changed');
    expect(card.status).toBe('CANCELED');
  });

  it('reactivating a blocked card records a status change', () => {
    const { services, personAccount, tracker } = createFakeWorld();
    const card = services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: true, brand: 'VISA' });
    services.cards.update(card.id, { status: 'BLOCKED' });

    services.cards.update(card.id, { status: 'ACTIVE' });

    expect(card.status).toBe('ACTIVE');
    expect(tracker.events.filter((entry) => entry.event === 'card_status_changed')).toHaveLength(2);
  });
});
