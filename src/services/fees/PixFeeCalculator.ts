/**
 * What it is: fee strategy for Pix charges.
 * Why it exists: each payment method has its own rule (see FeeCalculator).
 * Used by: FeeCalculatorRegistry.
 */
import { PIX_FEE_BPS } from '../../config/fees.ts';
import type { Money } from '../../domain/value-objects/Money.ts';
import { applyRate, type FeeCalculator } from './FeeCalculator.ts';

export class PixFeeCalculator implements FeeCalculator {
  readonly method = 'PIX';

  /** Pix: fixed percentage fee (zero in the demo). Installments don't apply. */
  calculate(amount: Money): Money {
    return applyRate(amount, PIX_FEE_BPS);
  }
}
