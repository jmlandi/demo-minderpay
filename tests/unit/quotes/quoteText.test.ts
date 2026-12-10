/**
 * What it is: tests of the Title Case check for quote text.
 * Why it exists: the welcome page must not show quotes where every word is capitalized.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { looksTitleCased } from '../../../src/quotes/quoteText.ts';

describe('looksTitleCased', () => {
  it('is true for a quote where every word is capitalized', () => {
    expect(looksTitleCased("Don'T Find Fault, Find A Remedy.")).toBe(true);
  });

  it('is false for a normal sentence', () => {
    expect(looksTitleCased("Don't find fault, find a remedy.")).toBe(false);
  });

  it('is false when only some words are capitalized', () => {
    expect(looksTitleCased('Be yourself; everyone else is already taken.')).toBe(false);
  });

  it('is false for a two-word quote, which is too short to judge', () => {
    expect(looksTitleCased('Carpe Diem.')).toBe(false);
  });

  it('is false for an empty text', () => {
    expect(looksTitleCased('')).toBe(false);
  });

  it('looks past a leading quote mark, bracket or dash on a word', () => {
    expect(looksTitleCased('"Be Yourself Always Now"')).toBe(true);
    expect(looksTitleCased('(Find) —Fault —Find (A) Remedy')).toBe(true);
    expect(looksTitleCased('"be yourself, always now"')).toBe(false);
  });

  it('ignores words without letters, such as numbers and dashes', () => {
    expect(looksTitleCased('Find 1 Fault — Find 2 Remedy')).toBe(true);
    expect(looksTitleCased('find 1 fault — find 2 remedy')).toBe(false);
  });

  it('counts accented capitals as capitals', () => {
    expect(looksTitleCased('Ótimo Dia Para Viver')).toBe(true);
  });
});
