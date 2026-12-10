/**
 * What it is: tests of the QUOTES_MODE switch (live or local source).
 * Why it exists: a wrong switch would send the welcome page to the network when the owner chose local.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { createQuoteSource } from '../../../src/quotes/createQuoteSource.ts';
import { DummyJsonQuoteSource } from '../../../src/quotes/DummyJsonQuoteSource.ts';
import { LocalQuoteSource } from '../../../src/quotes/LocalQuoteSource.ts';

describe('createQuoteSource', () => {
  it('live uses the DummyJSON API and local uses the built-in list', () => {
    expect(createQuoteSource('live')).toBeInstanceOf(DummyJsonQuoteSource);
    expect(createQuoteSource('local')).toBeInstanceOf(LocalQuoteSource);
  });
});
