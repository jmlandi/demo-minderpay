/**
 * What it is: the interface every quote source implements.
 * Why it exists: lets QuoteService use a live API or a local list without changing, and lets tests pass a fake.
 * Used by: services/QuoteService.ts, quotes/createQuoteSource.ts and container.ts.
 */
import type { Quote } from './Quote.ts';

export interface IQuoteSource {
  /** Returns the quotes that can be shown. Rejects when they cannot be loaded. */
  fetchQuotes(): Promise<Quote[]>;
}
