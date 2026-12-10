/**
 * What it is: loads quotes from the public DummyJSON quotes API (no key, no user data sent).
 * Why it exists: the live mode of the welcome page. Only the quote text and author are read; everything else is ignored.
 *   Docs: https://dummyjson.com/docs/quotes
 *   Quotes written in Title Case are dropped, not rewritten (see quoteText.ts): about half of the API's quotes are.
 * Used by: quotes/createQuoteSource.ts (mode `live`).
 */
import { z } from 'zod';
import type { IQuoteSource } from './IQuoteSource.ts';
import type { Quote } from './Quote.ts';
import { looksTitleCased } from './quoteText.ts';

const QUOTES_URL = 'https://dummyjson.com/quotes?limit=0';
const MAX_TEXT = 140;
const MAX_AUTHOR = 60;

// Only the two fields we use. Zod drops the rest of each item.
const responseSchema = z.object({
  quotes: z.array(z.object({ quote: z.string(), author: z.string() })),
});

export class DummyJsonQuoteSource implements IQuoteSource {
  /** `fetchFn` is injected so tests never call the network; `timeoutMs` bounds the whole request, body included. */
  constructor(
    private readonly fetchFn: typeof fetch = fetch,
    private readonly timeoutMs = 1500,
  ) {}

  /** Fetches the API, keeps the quotes that fit the page, and throws when none is usable. */
  async fetchQuotes(): Promise<Quote[]> {
    // `redirect: 'error'`: a redirect from the API fails the request instead of being followed to another host.
    const response = await this.fetchFn(QUOTES_URL, {
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) throw new Error(`Quote API answered ${response.status}`);

    const body = responseSchema.parse(await response.json());
    const quotes = body.quotes.flatMap(({ quote, author }) => {
      const text = quote.trim();
      const by = author.trim();
      const fits = text.length >= 1 && text.length <= MAX_TEXT && by.length >= 1 && by.length <= MAX_AUTHOR && !looksTitleCased(text);
      return fits ? [{ text, author: by }] : [];
    });
    if (quotes.length === 0) throw new Error('Quote API returned no usable quotes');
    return quotes;
  }
}
