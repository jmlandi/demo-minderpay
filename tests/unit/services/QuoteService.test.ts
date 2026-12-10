/**
 * What it is: tests of QuoteService (cache, retry window, wait limit and fallback) with a fake source and a fake clock.
 * Why it exists: the welcome page must never wait long or fail because the live API is slow or down.
 * Used by: `npm test`.
 */
import { describe, expect, it, vi } from 'vitest';
import type { IQuoteSource } from '../../../src/quotes/IQuoteSource.ts';
import type { Quote } from '../../../src/quotes/Quote.ts';
import { QuoteService } from '../../../src/services/QuoteService.ts';

const LIVE: Quote[] = [{ text: 'Live quote', author: 'Live' }];
const LOCAL: Quote[] = [{ text: 'Local quote', author: 'Local' }];
const SIX_HOURS = 6 * 60 * 60 * 1000;
const FIVE_MINUTES = 5 * 60 * 1000;

/** A source that counts its calls and answers with `respond`. */
class FakeSource implements IQuoteSource {
  calls = 0;
  constructor(private readonly respond: () => Promise<Quote[]> = async () => LIVE) {}
  fetchQuotes(): Promise<Quote[]> {
    this.calls += 1;
    return this.respond();
  }
}

/** A clock the test moves by hand. */
function fakeClock() {
  let now = 1_000_000;
  return { now: () => now, advance: (ms: number) => void (now += ms) };
}

/** Lets pending promises and timers run once. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function makeService(source: IQuoteSource, options: { clock?: ReturnType<typeof fakeClock>; waitMs?: number } = {}) {
  const clock = options.clock ?? fakeClock();
  const fallback = new FakeSource(async () => LOCAL);
  // random() = 0 always picks the first quote, so the tests know which one comes back.
  return { clock, service: new QuoteService(source, fallback, clock.now, () => 0, SIX_HOURS, FIVE_MINUTES, options.waitMs), fallback };
}

describe('QuoteService', () => {
  it('two picks call the source once: the second comes from the cache', async () => {
    const source = new FakeSource();
    const { service } = makeService(source);
    expect(await service.pick()).toEqual(LIVE[0]);
    expect(await service.pick()).toEqual(LIVE[0]);
    expect(source.calls).toBe(1);
  });

  it('two picks at the same time share one load', async () => {
    const source = new FakeSource();
    const { service } = makeService(source);
    await Promise.all([service.pick(), service.pick()]);
    expect(source.calls).toBe(1);
  });

  it('loads again only after the six-hour cache expires', async () => {
    const source = new FakeSource();
    const { service, clock } = makeService(source);
    await service.pick();
    clock.advance(SIX_HOURS - 1);
    await service.pick();
    expect(source.calls).toBe(1);
    clock.advance(1);
    await service.pick();
    expect(source.calls).toBe(2);
  });

  it('a source error gives a local quote, and no retry before five minutes', async () => {
    const source = new FakeSource(async () => {
      throw new TypeError('network down');
    });
    const { service, clock } = makeService(source);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(await service.pick()).toEqual(LOCAL[0]);
    expect(source.calls).toBe(1);

    clock.advance(FIVE_MINUTES - 1);
    expect(await service.pick()).toEqual(LOCAL[0]);
    expect(source.calls).toBe(1);

    clock.advance(1);
    await service.pick();
    expect(source.calls).toBe(2);
    vi.restoreAllMocks();
  });

  it('logs the error name only, never the message', async () => {
    const source = new FakeSource(async () => {
      throw new TypeError('secret body text');
    });
    const { service } = makeService(source);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await service.pick();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('TypeError'));
    expect(warn.mock.calls.flat().join(' ')).not.toContain('secret body text');
    vi.restoreAllMocks();
  });

  it('a slow source gives a local quote now; the late result fills the cache for the next pick', async () => {
    let finish!: (quotes: Quote[]) => void;
    const source = new FakeSource(() => new Promise<Quote[]>((resolve) => (finish = resolve)));
    const { service } = makeService(source, { waitMs: 5 });

    expect(await service.pick()).toEqual(LOCAL[0]);
    finish(LIVE);
    await flush();

    expect(await service.pick()).toEqual(LIVE[0]);
    expect(source.calls).toBe(1);
  });

  it('warm() fills the cache and never throws, even when the source fails', async () => {
    const good = new FakeSource();
    const { service } = makeService(good);
    expect(() => service.warm()).not.toThrow();
    await flush();
    expect(await service.pick()).toEqual(LIVE[0]);
    expect(good.calls).toBe(1);

    const bad = new FakeSource(async () => {
      throw new Error('down');
    });
    const failing = makeService(bad).service;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(() => failing.warm()).not.toThrow();
    await flush();
    expect(await failing.pick()).toEqual(LOCAL[0]);
    vi.restoreAllMocks();
  });

  it('treats an empty list from the source as a failure', async () => {
    const source = new FakeSource(async () => []);
    const { service } = makeService(source);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await service.pick()).toEqual(LOCAL[0]);
    vi.restoreAllMocks();
  });
});
