/**
 * What it is: tests of the "amount typed in reais" → cents conversion (screen forms).
 */
import { describe, expect, it } from 'vitest';
import { parseBrlToCents } from '../../../src/validators/web.validators.ts';

describe('parseBrlToCents', () => {
  it('accepts the common Brazilian formats', () => {
    expect(parseBrlToCents('12')).toBe(1200);
    expect(parseBrlToCents('12,5')).toBe(1250);
    expect(parseBrlToCents('12,05')).toBe(1205);
    expect(parseBrlToCents('1.234,56')).toBe(123_456);
    expect(parseBrlToCents('1234,56')).toBe(123_456);
    expect(parseBrlToCents('R$ 0,99')).toBe(99);
  });

  it('rejects ambiguous or invalid formats', () => {
    for (const invalid of ['', 'abc', '12,345', '1.23,00', '12.5', '-5', '1,2,3']) {
      expect(parseBrlToCents(invalid)).toBeNull();
    }
  });
});
