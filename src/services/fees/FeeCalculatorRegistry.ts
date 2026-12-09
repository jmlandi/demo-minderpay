/**
 * What it is: "catalog" that returns the right fee strategy for each payment method.
 * Why it exists: ChargeService asks "what's the calculator for PIX?" with no `if` or `switch`.
 *   New payment method = new class + register it here (in the container).
 * Used by: ChargeService; wired in container.ts.
 */
import type { ChargeMethod } from '../../domain/enums.ts';
import type { Money } from '../../domain/value-objects/Money.ts';
import type { FeeCalculator } from './FeeCalculator.ts';

export class FeeCalculatorRegistry {
  private readonly byMethod: Map<ChargeMethod, FeeCalculator>;

  constructor(calculators: FeeCalculator[]) {
    this.byMethod = new Map(calculators.map((calculator) => [calculator.method, calculator]));
  }

  /** Calculates the fee using the strategy registered for the method. */
  feeFor(method: ChargeMethod, amount: Money, installments: number): Money {
    const calculator = this.byMethod.get(method);
    if (!calculator) throw new Error(`Nenhuma calculadora de taxa registrada para ${method}`);
    return calculator.calculate(amount, installments);
  }
}
