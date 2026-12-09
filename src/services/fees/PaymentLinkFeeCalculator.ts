/**
 * What it is: fee strategy for payment links (remote sale, paid by credit card).
 * Why it exists: each payment method has its own rule (see FeeCalculator).
 * Used by: FeeCalculatorRegistry.
 */
import { PAYMENT_LINK_SURCHARGE_BPS } from '../../config/fees.ts';
import type { Money } from '../../domain/value-objects/Money.ts';
import { creditRateFor } from './CreditFeeCalculator.ts';
import { applyRate, type FeeCalculator } from './FeeCalculator.ts';

export class PaymentLinkFeeCalculator implements FeeCalculator {
  readonly method = 'PAYMENT_LINK';

  /** Link: the credit fee for the same installments + a fixed extra. */
  calculate(amount: Money, installments: number): Money {
    return applyRate(amount, creditRateFor(installments) + PAYMENT_LINK_SURCHARGE_BPS);
  }
}
