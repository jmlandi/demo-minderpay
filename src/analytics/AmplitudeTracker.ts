/**
 * What it is: product events (pix_sent, charge_paid...) sent to Amplitude's standard analytics.
 * Why it exists: the same IAnalyticsDestination contract as ConsoleTracker, so the services don't change.
 * Used by: analyticsWiring.ts (when AMPLITUDE_API_KEY is set). `productSessionFor` is also used by ConsoleTracker.
 */
import type { AnalyticsEvent, AnalyticsProperties, IAnalyticsDestination } from './IAnalyticsTracker.ts';
import type { ProductSessions } from './ProductSessions.ts';

/** Only the part of the Amplitude Node client this file uses (keeps it easy to fake in tests). */
export interface AmplitudeEventSink {
  track(event: {
    event_type: string;
    user_id?: string;
    device_id?: string;
    session_id?: number;
    event_properties?: Record<string, unknown>;
  }): unknown;
}

/** Events with no account (e.g., a health check) are grouped under one demo device. */
const SERVER_DEVICE_ID = 'minders-pay-server';

/**
 * The session rules, shared by the live and the dry-run tracker: `signed_in` starts a new session, every other event
 * of the account keeps (or reopens) the current one, and `close` (call it after sending) ends it for `signed_out`.
 */
export function productSessionFor(
  sessions: ProductSessions,
  event: AnalyticsEvent,
  accountId: string,
): { sessionId: number; close: () => void } {
  const sessionId = event === 'signed_in' ? sessions.start(accountId) : sessions.touch(accountId);
  return { sessionId, close: () => (event === 'signed_out' ? sessions.end(accountId) : undefined) };
}

export class AmplitudeTracker implements IAnalyticsDestination {
  constructor(
    private readonly sink: AmplitudeEventSink,
    private readonly sessions: ProductSessions,
  ) {}

  /** The account id becomes the user id and carries the product session; the other properties are ids, amounts and types only. */
  track(event: AnalyticsEvent, properties: AnalyticsProperties): void {
    const accountId = properties.accountId;
    if (typeof accountId !== 'string') {
      this.sink.track({ event_type: event, device_id: SERVER_DEVICE_ID, event_properties: properties });
      return;
    }
    const session = productSessionFor(this.sessions, event, accountId);
    this.sink.track({ event_type: event, user_id: accountId, session_id: session.sessionId, event_properties: properties });
    session.close();
  }
}
