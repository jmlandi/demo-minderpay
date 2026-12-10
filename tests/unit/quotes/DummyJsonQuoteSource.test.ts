/**
 * What it is: tests of the DummyJSON quote source, with a fake fetch (no network).
 * Why it exists: the live quotes come from a public API; these tests pin the shape check and the length filter.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { DummyJsonQuoteSource } from '../../../src/quotes/DummyJsonQuoteSource.ts';

/** A fake fetch that answers with the given body and status, and records each URL and request init it was asked with. */
function fakeFetch(body: unknown, status = 200) {
  const urls: string[] = [];
  const inits: RequestInit[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    urls.push(String(input));
    inits.push(init ?? {});
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { fetchFn, urls, inits };
}

describe('DummyJsonQuoteSource', () => {
  it('reads the quotes and authors from the API, trimmed', async () => {
    const { fetchFn, urls } = fakeFetch({
      quotes: [{ id: 1, quote: '  Keep it simple.  ', author: ' Someone ' }],
      total: 1,
    });
    const quotes = await new DummyJsonQuoteSource(fetchFn).fetchQuotes();
    expect(quotes).toEqual([{ text: 'Keep it simple.', author: 'Someone' }]);
    expect(urls).toEqual(['https://dummyjson.com/quotes?limit=0']);
  });

  it('does not follow redirects, so the request cannot move to another host', async () => {
    const { fetchFn, inits } = fakeFetch({ quotes: [{ id: 1, quote: 'Kept', author: 'Ok' }] });
    await new DummyJsonQuoteSource(fetchFn).fetchQuotes();
    expect(inits[0]?.redirect).toBe('error');
  });

  it('drops a quote of 141 characters, but keeps one of 140', async () => {
    const { fetchFn } = fakeFetch({
      quotes: [
        { id: 1, quote: 'a'.repeat(141), author: 'Long' },
        { id: 2, quote: 'b'.repeat(140), author: 'Exact' },
      ],
    });
    const quotes = await new DummyJsonQuoteSource(fetchFn).fetchQuotes();
    expect(quotes).toEqual([{ text: 'b'.repeat(140), author: 'Exact' }]);
  });

  it('drops a quote whose author is longer than 60 characters or blank', async () => {
    const { fetchFn } = fakeFetch({
      quotes: [
        { id: 1, quote: 'Fine', author: 'x'.repeat(61) },
        { id: 2, quote: 'Fine too', author: '   ' },
        { id: 3, quote: 'Kept', author: 'Ok' },
      ],
    });
    expect(await new DummyJsonQuoteSource(fetchFn).fetchQuotes()).toEqual([{ text: 'Kept', author: 'Ok' }]);
  });

  it('drops a Title Cased quote and keeps the normal one', async () => {
    const { fetchFn } = fakeFetch({
      quotes: [
        { id: 1, quote: "Don'T Find Fault, Find A Remedy.", author: 'Henry Ford' },
        { id: 2, quote: "Don't find fault, find a remedy.", author: 'Henry Ford' },
      ],
    });
    const quotes = await new DummyJsonQuoteSource(fetchFn).fetchQuotes();
    expect(quotes).toEqual([{ text: "Don't find fault, find a remedy.", author: 'Henry Ford' }]);
  });

  it('throws "no usable quotes" when every quote is Title Cased', async () => {
    const { fetchFn } = fakeFetch({
      quotes: [{ id: 1, quote: "Don'T Find Fault, Find A Remedy.", author: 'Henry Ford' }],
    });
    await expect(new DummyJsonQuoteSource(fetchFn).fetchQuotes()).rejects.toThrow(/no usable quotes/);
  });

  it('throws on a non-2xx status', async () => {
    const { fetchFn } = fakeFetch({ message: 'boom' }, 500);
    await expect(new DummyJsonQuoteSource(fetchFn).fetchQuotes()).rejects.toThrow(/500/);
  });

  it('throws on a body with the wrong shape', async () => {
    const { fetchFn } = fakeFetch({ items: [] });
    await expect(new DummyJsonQuoteSource(fetchFn).fetchQuotes()).rejects.toThrow();
  });

  it('throws when no quote is usable after the filter', async () => {
    const { fetchFn } = fakeFetch({ quotes: [{ id: 1, quote: 'c'.repeat(200), author: 'Too long' }] });
    await expect(new DummyJsonQuoteSource(fetchFn).fetchQuotes()).rejects.toThrow(/no usable quotes/);
  });
});
