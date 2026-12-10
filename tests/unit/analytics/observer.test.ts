/**
 * What it is: tests of the observer hook in GovernedTracker: it sees what was accepted (and where it goes), and what
 *   was rejected (field names only), and it never stops tracking.
 * Why it exists: the "Ao vivo" screen is fed by this hook. It must not see values it should not, and a broken
 *   observer must not break a payment's tracking.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { GovernedTracker, type AnalyticsObserver } from '../../../src/analytics/GovernedTracker.ts';
import type { AnalyticsEvent, IAnalyticsDestination } from '../../../src/analytics/IAnalyticsTracker.ts';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const TRANSACTION_ID = '22222222-2222-4222-8222-222222222222';
const PAGE = { screen: 'home', locale: 'pt-BR', accountId: ACCOUNT_ID } as const;
const PIX = { accountId: ACCOUNT_ID, transactionId: TRANSACTION_ID, amountCents: 1500, isInternal: false } as const;

/** One fake destination shared by the three providers, and the list of what it received. */
function providers() {
  const received: AnalyticsEvent[] = [];
  const destination: IAnalyticsDestination = { track: (event) => void received.push(event) };
  return { received, routes: { amplitude: destination, braze: destination, airbridge: destination } };
}

function spyObserver(): {
  observer: AnalyticsObserver;
  accepted: { event: string; destinations: string[] }[];
  rejected: { event: string; fields: string[] }[];
} {
  const accepted: { event: string; destinations: string[] }[] = [];
  const rejected: { event: string; fields: string[] }[] = [];
  const observer: AnalyticsObserver = {
    accepted: (event, _properties, names) => accepted.push({ event, destinations: [...names] }),
    rejected: (event, fields) => rejected.push({ event, fields: [...fields] }),
  };
  return { observer, accepted, rejected };
}

describe('GovernedTracker observer', () => {
  it('a screen view is accepted for amplitude only', () => {
    const spy = spyObserver();
    new GovernedTracker(providers().routes, () => undefined, spy.observer).track('page_viewed', PAGE);
    expect(spy.accepted).toEqual([{ event: 'page_viewed', destinations: ['amplitude'] }]);
  });

  it('a Pix is accepted for amplitude, braze and airbridge', () => {
    const spy = spyObserver();
    new GovernedTracker(providers().routes, () => undefined, spy.observer).track('pix_sent', PIX);
    expect(spy.accepted).toEqual([{ event: 'pix_sent', destinations: ['amplitude', 'braze', 'airbridge'] }]);
  });

  it('a rejected event reports its field names and never its values', () => {
    const spy = spyObserver();
    const received = providers();
    new GovernedTracker(received.routes, () => undefined, spy.observer).track('pix_sent', {
      ...PIX,
      amountCents: 'R$ 15,00 para Maria' as unknown as number,
    });
    expect(spy.rejected).toEqual([{ event: 'pix_sent', fields: ['amountCents'] }]);
    expect(JSON.stringify(spy.rejected)).not.toContain('Maria');
    expect(received.received).toEqual([]);
  });

  it('a throwing observer does not stop the fan-out, and only the fixed line is logged', () => {
    const received = providers();
    const lines: string[] = [];
    const observer: AnalyticsObserver = {
      accepted: () => {
        throw new Error('observer broke');
      },
      rejected: () => undefined,
    };
    new GovernedTracker(received.routes, (line) => lines.push(line), observer).track('page_viewed', PAGE);
    expect(received.received).toEqual(['page_viewed']);
    expect(lines).toEqual(['[analytics] observer failed']);
  });
});
