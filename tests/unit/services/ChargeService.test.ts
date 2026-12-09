/**
 * What it is: tests of ChargeService — creation, payment (gross + fee in the ledger), refund and idempotency.
 */
import { describe, expect, it } from 'vitest';
import { ConflictError, IdempotencyKeyReusedError } from '../../../src/domain/errors.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

const CREDIT_3X = { amountCents: 10_000, method: 'CREDIT' as const, installments: 3, description: 'Mesa' };

describe('ChargeService', () => {
  it('quote shows fee and net without creating anything', () => {
    const { services, repositories } = createFakeWorld();
    expect(services.charges.quote(CREDIT_3X)).toEqual({ amountCents: 10_000, feeCents: 612, netAmountCents: 9388 });
    expect(repositories.charges.items.size).toBe(0);
  });

  it('paying credits the gross, debits the fee and the merchant keeps the net', () => {
    const { services, merchantAccount, repositories, tracker } = createFakeWorld();
    const charge = services.charges.create(merchantAccount.id, CREDIT_3X);
    services.charges.pay(charge.id, 'pay-key-0001');

    expect(charge.status).toBe('PAID');
    expect(merchantAccount.balance.cents).toBe(9388);
    const types = repositories.transactions.items.map((t) => [t.type, t.direction, t.amount.cents]);
    expect(types).toEqual([
      ['CHARGE_SETTLEMENT', 'CREDIT', 10_000],
      ['FEE', 'DEBIT', 612],
    ]);
    expect(tracker.events.map((e) => e.event)).toEqual(['charge_created', 'charge_paid']);
  });

  it("Pix without fee: doesn't create a FEE entry", () => {
    const { services, merchantAccount, repositories } = createFakeWorld();
    const charge = services.charges.create(merchantAccount.id, { ...CREDIT_3X, method: 'PIX', installments: 1 });
    services.charges.pay(charge.id, 'pay-key-0001');
    expect(repositories.transactions.items.map((t) => t.type)).toEqual(['CHARGE_SETTLEMENT']);
    expect(merchantAccount.balance.cents).toBe(10_000);
  });

  it("idempotent payment and doesn't pay twice", () => {
    const { services, merchantAccount } = createFakeWorld();
    const charge = services.charges.create(merchantAccount.id, CREDIT_3X);
    services.charges.pay(charge.id, 'pay-key-0001');
    services.charges.pay(charge.id, 'pay-key-0001');
    expect(merchantAccount.balance.cents).toBe(9388);
    expect(() => services.charges.pay(charge.id, 'pay-key-0002')).toThrow(ConflictError);
  });

  it('the payment key of another charge is a conflict', () => {
    const { services, merchantAccount } = createFakeWorld();
    const first = services.charges.create(merchantAccount.id, CREDIT_3X);
    const second = services.charges.create(merchantAccount.id, CREDIT_3X);
    services.charges.pay(first.id, 'pay-key-0001');
    expect(() => services.charges.pay(second.id, 'pay-key-0001')).toThrow(IdempotencyKeyReusedError);
  });

  it("refund returns the net and zeroes the merchant's balance", () => {
    const { services, merchantAccount } = createFakeWorld();
    const charge = services.charges.create(merchantAccount.id, CREDIT_3X);
    services.charges.pay(charge.id, 'pay-key-0001');
    services.charges.refund(charge.id, 'refund-key-01');
    expect(charge.status).toBe('REFUNDED');
    expect(merchantAccount.balance.cents).toBe(0);
    // Repeating with the same key doesn't refund again.
    expect(services.charges.refund(charge.id, 'refund-key-01').status).toBe('REFUNDED');
  });

  it('only changes and cancels pending charges; the fee is recalculated', () => {
    const { services, merchantAccount } = createFakeWorld();
    const charge = services.charges.create(merchantAccount.id, CREDIT_3X);
    const revised = services.charges.revise(charge.id, { installments: 1 });
    expect(revised.fee.cents).toBe(315);
    services.charges.pay(charge.id, 'pay-key-0001');
    expect(() => services.charges.revise(charge.id, { installments: 2 })).toThrow(ConflictError);
    expect(() => services.charges.cancel(charge.id)).toThrow(ConflictError);
  });
});
