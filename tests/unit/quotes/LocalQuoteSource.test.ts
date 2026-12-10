/**
 * What it is: tests of the six built-in quotes (the local source).
 * Why it exists: this list is the fallback and the default in tests, CI and the seed, so it must stay exact and short.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { LocalQuoteSource } from '../../../src/quotes/LocalQuoteSource.ts';
import { looksTitleCased } from '../../../src/quotes/quoteText.ts';

describe('LocalQuoteSource', () => {
  it('has exactly six quotes, each at most 140 characters', async () => {
    const quotes = await new LocalQuoteSource().fetchQuotes();
    expect(quotes).toHaveLength(6);
    for (const quote of quotes) {
      expect(quote.text.length).toBeLessThanOrEqual(140);
      expect(quote.author.length).toBeGreaterThan(0);
    }
  });

  it('has no Title Cased quote, so the fallback never shows one', async () => {
    const quotes = await new LocalQuoteSource().fetchQuotes();
    for (const quote of quotes) expect(looksTitleCased(quote.text)).toBe(false);
  });

  it('returns copies, so a caller cannot change the list', async () => {
    const source = new LocalQuoteSource();
    const first = await source.fetchQuotes();
    first[0]!.text = 'changed';
    expect((await source.fetchQuotes())[0]?.text).not.toBe('changed');
  });
});
