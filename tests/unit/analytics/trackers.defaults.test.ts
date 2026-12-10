/**
 * What it is: tests of the default behaviour of the analytics trackers when no logger is passed.
 * Why it exists: in the app the trackers are built without a logger, so the default output must work.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompositeTracker } from '../../../src/analytics/CompositeTracker.ts';
import { GovernedTracker } from '../../../src/analytics/GovernedTracker.ts';
import type { IAnalyticsDestination } from '../../../src/analytics/IAnalyticsTracker.ts';

describe('CompositeTracker: failures that are not Error objects', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('a tracker that throws a plain string is logged as a generic error, and the others still run', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const seen: string[] = [];
    const broken: IAnalyticsDestination = {
      track: () => {
        throw 'falha';
      },
    };
    const working: IAnalyticsDestination = { track: (event) => void seen.push(event) };

    new CompositeTracker([broken, working]).track('pix_sent', { accountId: '11111111-1111-4111-8111-111111111111', transactionId: '22222222-2222-4222-8222-222222222222' } as never);

    expect(seen).toEqual(['pix_sent']);
    expect(warn).toHaveBeenCalledWith('[analytics] tracker failed: error');
  });
});

describe('GovernedTracker: default logger', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs a rejected event by name and field, on the console, when no logger is passed', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const sent: string[] = [];
    const tracker = new GovernedTracker({ amplitude: { track: (event) => void sent.push(event) } });

    tracker.track('pix_sent', {} as never);

    expect(sent).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    const [line] = warn.mock.calls[0] ?? [];
    expect(JSON.parse(String(line))).toMatchObject({ type: 'analytics_rejected', event: 'pix_sent' });
  });
});
