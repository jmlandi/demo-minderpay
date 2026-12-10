/**
 * What it is: the shape of one quote shown on the welcome page.
 * Why it exists: every quote source (live API or local list) returns the same shape, so the page never cares where it came from.
 * Used by: quotes/IQuoteSource.ts, quotes/*QuoteSource.ts, services/QuoteService.ts and the welcome page.
 */

/** A short quote and the person it is attributed to. */
export interface Quote {
  text: string;
  author: string;
}
