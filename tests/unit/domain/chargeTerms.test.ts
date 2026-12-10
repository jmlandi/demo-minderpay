/**
 * What it is: tests of validateChargeTerms, the rules for the number of installments and the fee.
 * Why it exists: the services reject these inputs earlier, so these rules are checked directly here.
 */
import { describe, expect, it } from 'vitest';
import { validateChargeTerms } from '../../../src/domain/entities/Charge.ts';
import { BusinessRuleError, ValidationError } from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';

describe('validateChargeTerms', () => {
  it('accepts a valid credit charge whose fee is below the amount', () => {
    expect(() =>
      validateChargeTerms({ amount: Money.fromCents(10_000), method: 'CREDIT', installments: 12 }, Money.fromCents(500)),
    ).not.toThrow();
  });

  it('rejects more installments than the maximum', () => {
    expect(() =>
      validateChargeTerms({ amount: Money.fromCents(10_000), method: 'CREDIT', installments: 13 }, Money.fromCents(0)),
    ).toThrow(ValidationError);
  });

  it('rejects fewer installments than the minimum', () => {
    expect(() =>
      validateChargeTerms({ amount: Money.fromCents(10_000), method: 'CREDIT', installments: 0 }, Money.fromCents(0)),
    ).toThrow(ValidationError);
  });

  it('rejects a fee bigger than the amount', () => {
    const error = (() => {
      try {
        validateChargeTerms({ amount: Money.fromCents(100), method: 'PIX', installments: 1 }, Money.fromCents(101));
      } catch (caught) {
        return caught;
      }
      return undefined;
    })();
    expect(error).toBeInstanceOf(BusinessRuleError);
    expect(error).toMatchObject({ code: 'FEE_EXCEEDS_AMOUNT' });
  });
});
