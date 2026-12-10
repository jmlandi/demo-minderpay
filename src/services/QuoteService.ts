/**
 * What it is: picks the quote for the welcome page, with a cache and a fallback.
 * Why it exists: the page must never wait long or fail because a public API is slow. It waits at most `waitMs`,
 *   caches a good list for `ttlMs`, and after a failure waits `retryAfterMs` before trying again.
 *   A load that finishes late still fills the cache, so the next page gets the live quote.
 * Used by: controllers/web/WelcomeWebController.tsx and container.ts (warm-up in server.ts).
 */
import type { IQuoteSource } from '../quotes/IQuoteSource.ts';
import type { Quote } from '../quotes/Quote.ts';

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const FIVE_MINUTES_MS = 5 * 60 * 1000;
const DEFAULT_WAIT_MS = 800;

interface QuoteCache {
  quotes: Quote[];
  loadedAt: number;
}

export class QuoteService {
  private cache: QuoteCache | null = null;
  private lastFailureAt: number | null = null;
  /** The load in progress, shared by every caller so only one request runs at a time. */
  private pending: Promise<Quote[] | null> | null = null;

  /** The clock, random and timing values are injected so tests control them. */
  constructor(
    private readonly source: IQuoteSource,
    private readonly fallback: IQuoteSource,
    private readonly clock: () => number = () => Date.now(),
    private readonly random: () => number = Math.random,
    private readonly ttlMs = SIX_HOURS_MS,
    private readonly retryAfterMs = FIVE_MINUTES_MS,
    private readonly waitMs = DEFAULT_WAIT_MS,
  ) {}

  /** Returns one quote: from the cache, from a fresh load (at most `waitMs`), or from the local fallback. */
  async pick(): Promise<Quote> {
    const now = this.clock();
    if (this.cache && now - this.cache.loadedAt < this.ttlMs) return this.randomFrom(this.cache.quotes);
    if (this.lastFailureAt !== null && now - this.lastFailureAt < this.retryAfterMs) return this.fallbackPick();

    const quotes = await this.waitAtMost(this.load(), this.waitMs);
    return quotes ? this.randomFrom(quotes) : this.fallbackPick();
  }

  /** Starts a load in the background (server start-up). Never throws. */
  warm(): void {
    void this.load();
  }

  /** Starts the load unless one is already running. The returned promise never rejects. */
  private load(): Promise<Quote[] | null> {
    this.pending ??= this.loadOnce().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  /** One request to the source. On failure it records the time and logs the error name only (never the body). */
  private async loadOnce(): Promise<Quote[] | null> {
    try {
      const quotes = await this.source.fetchQuotes();
      if (quotes.length === 0) throw new Error('empty quote list');
      this.cache = { quotes, loadedAt: this.clock() };
      this.lastFailureAt = null;
      return quotes;
    } catch (error) {
      this.lastFailureAt = this.clock();
      console.warn(`Quote source failed (${error instanceof Error ? error.name : 'unknown'}), using a local quote`);
      return null;
    }
  }

  /** Resolves with the load's result, or with null when `ms` passes first. The timer is cleared either way. */
  private waitAtMost(load: Promise<Quote[] | null>, ms: number): Promise<Quote[] | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    });
    return Promise.race([load, timeout]).finally(() => clearTimeout(timer));
  }

  private async fallbackPick(): Promise<Quote> {
    return this.randomFrom(await this.fallback.fetchQuotes());
  }

  private randomFrom(quotes: readonly Quote[]): Quote {
    const quote = quotes[Math.min(quotes.length - 1, Math.floor(this.random() * quotes.length))];
    if (!quote) throw new Error('no quotes to pick from');
    return quote;
  }
}
