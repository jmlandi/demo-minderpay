/**
 * What it is: tests of the cap on open live streams: a few per user, and a total for the server.
 * Why it exists: each open stream holds a connection and a timer; the caps keep one user (or a crowd) from using them all.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { StreamLimiter } from '../../../src/live/StreamLimiter.ts';

describe('StreamLimiter', () => {
  it('allows 3 streams per user and refuses the 4th', () => {
    const limiter = new StreamLimiter();
    expect([limiter.tryOpen('ana'), limiter.tryOpen('ana'), limiter.tryOpen('ana')]).toEqual([true, true, true]);
    expect(limiter.tryOpen('ana')).toBe(false);
    expect(limiter.tryOpen('bruno')).toBe(true);
  });

  it('allows 50 streams in total and refuses the 51st, whoever opens them', () => {
    const limiter = new StreamLimiter(3, 50);
    for (let user = 0; user < 50; user++) expect(limiter.tryOpen(`user-${user}`)).toBe(true);
    expect(limiter.tryOpen('one-more')).toBe(false);
  });

  it('close frees a slot for the user and for the total', () => {
    const limiter = new StreamLimiter(1, 1);
    expect(limiter.tryOpen('ana')).toBe(true);
    expect(limiter.tryOpen('ana')).toBe(false);
    limiter.close('ana');
    expect(limiter.tryOpen('ana')).toBe(true);
  });

  it('close of a stream that was never opened changes nothing', () => {
    const limiter = new StreamLimiter(1, 1);
    limiter.close('ghost');
    expect(limiter.tryOpen('ana')).toBe(true);
    expect(limiter.tryOpen('bruno')).toBe(false);
  });
});
