/**
 * What it is: fee strategy for debit charges.
 * Why it exists: each payment method has its own rule (see FeeCalculator).
 * Used by: FeeCalculatorRegistry.
 */
import { DEBIT_FEE_BPS } from '../../config/fees.ts';
import type { Money } from '../../domain/value-objects/Money.ts';
import { applyRate, type FeeCalculator } from './FeeCalculator.ts';

export class DebitFeeCalculator implements FeeCalculator {
  readonly method = 'DEBIT';

  /** Debit: single fee, no installments. */
  calculate(amount: Money): Money {
    return applyRate(amount, DEBIT_FEE_BPS);
  }
}
