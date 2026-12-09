/**
 * What it is: contract of a fee calculation "strategy" (one per payment method).
 * Why it exists: the "O" in SOLID (open/closed). To add a new payment method, just write
 *   another class that fulfills this contract and register it — without touching a giant `if/else`.
 * Used by: FeeCalculatorRegistry and ChargeService; implemented by the *FeeCalculator classes.
 */
import { BASIS_POINTS_PER_UNIT } from '../../config/fees.ts';
import type { ChargeMethod } from '../../domain/enums.ts';
import { Money } from '../../domain/value-objects/Money.ts';

export interface FeeCalculator {
  readonly method: ChargeMethod;
  /** Fee (MDR) charged to the merchant on the gross amount. */
  calculate(amount: Money, installments: number): Money;
}

/**
 * Applies a fee in basis points, rounding to the nearest cent.
 * E.g.: R$ 100,00 (10000) at 315 bps → 10000 × 315 / 10000 = 315 cents (R$ 3,15).
 */
export function applyRate(amount: Money, basisPoints: number): Money {
  return Money.fromCents(Math.round((amount.cents * basisPoints) / BASIS_POINTS_PER_UNIT));
}
