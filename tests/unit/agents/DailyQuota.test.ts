/**
 * What it is: tests of DailyQuota — the per-workspace daily cap on AI calls, reset at São Paulo midnight.
 */
import { describe, expect, it } from 'vitest';
import { DailyQuota, QuotaExceededError } from '../../../src/agents/DailyQuota.ts';

function clockAt(iso: string) {
  let current = new Date(iso).getTime();
  return {
    now: () => new Date(current),
    advance: (ms: number) => {
      current += ms;
    },
  };
}

describe('DailyQuota', () => {
  it('allows calls up to the limit and then throws QuotaExceededError', () => {
    const quota = new DailyQuota(2, clockAt('2026-12-10T12:00:00Z').now);
    quota.take();
    quota.take();
    expect(() => quota.take()).toThrow(QuotaExceededError);
    expect(quota.usage()).toEqual({ used: 2, limit: 2 });
  });

  it('does not count a refused call', () => {
    const quota = new DailyQuota(1, clockAt('2026-12-10T12:00:00Z').now);
    quota.take();
    expect(() => quota.take()).toThrow(QuotaExceededError);
    expect(() => quota.take()).toThrow(QuotaExceededError);
    expect(quota.usage().used).toBe(1);
  });

  it('starts a fresh count at São Paulo midnight', () => {
    // 2026-12-10 23:59 in São Paulo (UTC-3) is 02:59 UTC on the 11th.
    const clock = clockAt('2026-12-11T01:59:00Z');
    const quota = new DailyQuota(1, clock.now);
    quota.take();
    expect(() => quota.take()).toThrow(QuotaExceededError);

    clock.advance(2 * 60 * 1000); // 02:01 UTC = 23:01 São Paulo, still the same day
    expect(() => quota.take()).toThrow(QuotaExceededError);

    clock.advance(60 * 60 * 1000); // 03:01 UTC = 00:01 São Paulo, next day
    expect(() => quota.take()).not.toThrow();
    expect(quota.usage()).toEqual({ used: 1, limit: 1 });
  });

  it('uses the São Paulo day, not the UTC day, for the boundary', () => {
    // 2026-12-10 02:30 UTC is still 2026-12-09 23:30 in São Paulo.
    const clock = clockAt('2026-12-10T02:30:00Z');
    const quota = new DailyQuota(1, clock.now);
    quota.take();
    clock.advance(60 * 60 * 1000); // 03:30 UTC = 00:30 São Paulo on the 10th: new day
    expect(() => quota.take()).not.toThrow();
  });

  it('reports used and limit for an empty quota', () => {
    const quota = new DailyQuota(30, clockAt('2026-12-10T12:00:00Z').now);
    expect(quota.usage()).toEqual({ used: 0, limit: 30 });
  });

  it('rejects a non-positive limit', () => {
    expect(() => new DailyQuota(0)).toThrow(RangeError);
    expect(() => new DailyQuota(-1)).toThrow(RangeError);
    expect(() => new DailyQuota(1.5)).toThrow(RangeError);
  });
});
