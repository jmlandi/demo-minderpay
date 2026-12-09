/**
 * What it is: tests of the fee (MDR) strategies and the net calculation.
 */
import { describe, expect, it } from 'vitest';
import { Charge } from '../../../src/domain/entities/Charge.ts';
import { ValidationError } from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { createDefaultFeeRegistry } from '../../../src/services/fees/index.ts';

const registry = createDefaultFeeRegistry();
const ONE_HUNDRED_REAIS = Money.fromCents(10_000);

describe('fee strategies', () => {
  it('Pix has no fee', () => {
    expect(registry.feeFor('PIX', ONE_HUNDRED_REAIS, 1).cents).toBe(0);
  });

  it('debit charges 1.37%', () => {
    expect(registry.feeFor('DEBIT', ONE_HUNDRED_REAIS, 1).cents).toBe(137);
  });

  it('credit: the fee grows with the installments', () => {
    expect(registry.feeFor('CREDIT', ONE_HUNDRED_REAIS, 1).cents).toBe(315);
    expect(registry.feeFor('CREDIT', ONE_HUNDRED_REAIS, 12).cents).toBe(1240);
  });

  it('payment link = credit + 1 percentage point', () => {
    expect(registry.feeFor('PAYMENT_LINK', ONE_HUNDRED_REAIS, 2).cents).toBe(639);
  });

  it('rounds to the nearest cent', () => {
    // R$ 0,99 × 3,15% = 3,1185 cents → 3 cents
    expect(registry.feeFor('CREDIT', Money.fromCents(99), 1).cents).toBe(3);
    // R$ 0,50 × 1,37% = 0,685 cent → 1 cent
    expect(registry.feeFor('DEBIT', Money.fromCents(50), 1).cents).toBe(1);
  });

  it('installments outside 1–12 are invalid', () => {
    expect(() => registry.feeFor('CREDIT', ONE_HUNDRED_REAIS, 13)).toThrow(ValidationError);
  });
});

describe('Charge: gross = fee + net', () => {
  it('calculates the net from the fee', () => {
    const terms = { amount: ONE_HUNDRED_REAIS, method: 'CREDIT' as const, installments: 3 };
    const charge = Charge.create('account-1', terms, registry.feeFor('CREDIT', ONE_HUNDRED_REAIS, 3), 'Venda');
    expect(charge.fee.cents).toBe(612);
    expect(charge.netAmount.cents).toBe(9388);
  });

  it("Pix and debit can't be split into installments", () => {
    const terms = { amount: ONE_HUNDRED_REAIS, method: 'DEBIT' as const, installments: 2 };
    expect(() => Charge.create('account-1', terms, Money.zero(), 'Venda')).toThrow(ValidationError);
  });
});
