/**
 * What it is: tests of the Money Value Object.
 * Why it exists: ensure money is always an integer (cents) and never negative.
 */
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';

describe('Money', () => {
  it('adds and subtracts in cents without rounding errors', () => {
    const total = Money.fromCents(10).add(Money.fromCents(20));
    expect(total.cents).toBe(30);
    expect(total.subtract(Money.fromCents(30)).isZero()).toBe(true);
  });

  it("rejects fractional amounts (there's no half cent)", () => {
    expect(() => Money.fromCents(10.5)).toThrow(ValidationError);
  });

  it('rejects negative amounts', () => {
    expect(() => Money.fromCents(-1)).toThrow(ValidationError);
    expect(() => Money.fromCents(5).subtract(Money.fromCents(6))).toThrow(ValidationError);
  });

  it('compares by value', () => {
    expect(Money.fromCents(100).equals(Money.fromCents(100))).toBe(true);
    expect(Money.fromCents(99).isLessThan(Money.fromCents(100))).toBe(true);
  });
});
