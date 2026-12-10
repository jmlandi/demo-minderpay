/**
 * What it is: a fixed list of six quotes that ships with the app.
 * Why it exists: the fallback when the live API is slow or down, the default in tests, CI and the seed,
 *   so they never touch the network.
 * Used by: quotes/createQuoteSource.ts (mode `local`), container.ts (default source and fallback).
 */
import type { IQuoteSource } from './IQuoteSource.ts';
import type { Quote } from './Quote.ts';

const LOCAL_QUOTES: readonly Quote[] = [
  { text: 'The best way to predict the future is to invent it.', author: 'Alan Kay' },
  { text: 'Any sufficiently advanced technology is indistinguishable from magic.', author: 'Arthur C. Clarke' },
  { text: "The future is already here. It's just not very evenly distributed.", author: 'William Gibson' },
  { text: 'Simplicity is prerequisite for reliability.', author: 'Edsger W. Dijkstra' },
  { text: 'Talk is cheap. Show me the code.', author: 'Linus Torvalds' },
  { text: 'Premature optimization is the root of all evil.', author: 'Donald Knuth' },
];

export class LocalQuoteSource implements IQuoteSource {
  /** Returns a copy of the six local quotes. */
  async fetchQuotes(): Promise<Quote[]> {
    return LOCAL_QUOTES.map((quote) => ({ ...quote }));
  }
}
