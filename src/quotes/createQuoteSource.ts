/**
 * What it is: picks the quote source for the QUOTES_MODE setting.
 * Why it exists: keeps the choice between live and local in one place, outside the container and the server.
 * Used by: server.ts (reads QUOTES_MODE from the environment).
 */
import { DummyJsonQuoteSource } from './DummyJsonQuoteSource.ts';
import type { IQuoteSource } from './IQuoteSource.ts';
import { LocalQuoteSource } from './LocalQuoteSource.ts';

/** `live` = DummyJSON API; `local` = the six built-in quotes. */
export function createQuoteSource(mode: 'live' | 'local'): IQuoteSource {
  return mode === 'live' ? new DummyJsonQuoteSource() : new LocalQuoteSource();
}
