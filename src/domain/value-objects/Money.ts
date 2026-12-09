/**
 * What it is: money amount in integer cents (Value Object).
 * Why it exists: money in `float` causes rounding errors (0.1 + 0.2 ≠ 0.3).
 *   Storing integer cents, R$ 10,50 becomes 1050 and the math always adds up.
 *   "Money" pattern: https://martinfowler.com/eaaCatalog/money.html
 * Used by: entities (Account, Transaction, Charge...) and services.
 */
import { ValidationError } from '../errors.ts';

export class Money {
  private constructor(readonly cents: number) {}

  /** Creates from cents. Rejects fractions and negatives: balance and amounts are always ≥ 0. */
  static fromCents(cents: number): Money {
    if (!Number.isSafeInteger(cents)) {
      throw new ValidationError('INVALID_CENTS', `Valor em centavos deve ser inteiro: ${cents}`);
    }
    if (cents < 0) {
      throw new ValidationError('NEGATIVE_AMOUNT', `Valor não pode ser negativo: ${cents}`);
    }
    return new Money(cents);
  }

  /** Shortcut for "zero reais". */
  static zero(): Money {
    return new Money(0);
  }

  /** Adds two amounts and returns a new Money (Value Objects are immutable). */
  add(other: Money): Money {
    return Money.fromCents(this.cents + other.cents);
  }

  /** Subtracts; if the result would be negative, the caller must check first with `isLessThan`. */
  subtract(other: Money): Money {
    return Money.fromCents(this.cents - other.cents);
  }

  /** True when this amount is less than the other (e.g., balance lower than the debit). */
  isLessThan(other: Money): boolean {
    return this.cents < other.cents;
  }

  /** True when the amount is exactly zero. */
  isZero(): boolean {
    return this.cents === 0;
  }

  /** Compares by value, not by reference. */
  equals(other: Money): boolean {
    return this.cents === other.cents;
  }
}
