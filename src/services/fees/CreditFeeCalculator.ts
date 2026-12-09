/**
 * What it is: fee strategy for credit charges (single payment or installments).
 * Why it exists: with credit, the more installments, the higher the fee — the merchant gets paid earlier
 *   and the card machine "carries" the term (that's the idea behind receivables anticipation).
 * Used by: FeeCalculatorRegistry and PaymentLinkFeeCalculator.
 */
import { CREDIT_FEE_BPS_BY_INSTALLMENTS } from '../../config/fees.ts';
import { ValidationError } from '../../domain/errors.ts';
import type { Money } from '../../domain/value-objects/Money.ts';
import { applyRate, type FeeCalculator } from './FeeCalculator.ts';

/** Fee in basis points for N installments (1x to 12x). */
export function creditRateFor(installments: number): number {
  const rate = CREDIT_FEE_BPS_BY_INSTALLMENTS[installments - 1];
  if (rate === undefined) throw new ValidationError('INVALID_INSTALLMENTS', `Parcelamento inválido: ${installments}x`);
  return rate;
}

export class CreditFeeCalculator implements FeeCalculator {
  readonly method = 'CREDIT';

  /** Credit: fee according to the number of installments. */
  calculate(amount: Money, installments: number): Money {
    return applyRate(amount, creditRateFor(installments));
  }
}
