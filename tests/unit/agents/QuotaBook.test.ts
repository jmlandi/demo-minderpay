/**
 * What it is: unit tests of QuotaBook, which keeps one daily AI allowance per workspace key.
 * Why it exists: a reset or a delete of a workspace must not give its owner a new allowance for the day.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { QuotaBook } from '../../../src/agents/QuotaBook.ts';

const NOON = () => new Date('2026-12-10T15:00:00Z');

describe('QuotaBook', () => {
  it('returns the same allowance for the same workspace key, every time', () => {
    const book = new QuotaBook(2, NOON);
    expect(book.for('key-a')).toBe(book.for('key-a'));
  });

  it('gives each workspace key its own allowance', () => {
    const book = new QuotaBook(2, NOON);
    expect(book.for('key-a')).not.toBe(book.for('key-b'));
  });

  it('keeps the spent calls when a workspace is opened again (reset or delete)', () => {
    const book = new QuotaBook(1, NOON);
    book.for('key-a').take();
    expect(book.for('key-a').usage()).toEqual({ used: 1, limit: 1 });
  });

  it('uses the configured limit for every allowance', () => {
    const book = new QuotaBook(5, NOON);
    expect(book.for('key-a').usage().limit).toBe(5);
  });

  it('refuses a limit that is not a positive integer, when the first allowance is made', () => {
    expect(() => new QuotaBook(0, NOON).for('key-a')).toThrow(RangeError);
  });
});
