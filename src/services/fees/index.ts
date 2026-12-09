/**
 * What it is: builds the registry with all of the demo's fee strategies.
 * Why it exists: a single place to "turn on" the available payment methods.
 * Used by: container.ts and tests.
 */
import { CreditFeeCalculator } from './CreditFeeCalculator.ts';
import { DebitFeeCalculator } from './DebitFeeCalculator.ts';
import { FeeCalculatorRegistry } from './FeeCalculatorRegistry.ts';
import { PaymentLinkFeeCalculator } from './PaymentLinkFeeCalculator.ts';
import { PixFeeCalculator } from './PixFeeCalculator.ts';

/** Default registry: Pix, debit, credit and payment link. */
export function createDefaultFeeRegistry(): FeeCalculatorRegistry {
  return new FeeCalculatorRegistry([
    new PixFeeCalculator(),
    new DebitFeeCalculator(),
    new CreditFeeCalculator(),
    new PaymentLinkFeeCalculator(),
  ]);
}
