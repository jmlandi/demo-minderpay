/**
 * What it is: product events (pix_sent, charge_paid...) sent to Amplitude's standard analytics.
 * Why it exists: the same IAnalyticsDestination contract as ConsoleTracker, so the services don't change.
 * Used by: analyticsWiring.ts (when AMPLITUDE_API_KEY is set).
 */
import type { AnalyticsEvent, AnalyticsProperties, IAnalyticsDestination } from './IAnalyticsTracker.ts';

/** Only the part of the Amplitude Node client this file uses (keeps it easy to fake in tests). */
export interface AmplitudeEventSink {
  track(event: { event_type: string; user_id?: string; device_id?: string; event_properties?: Record<string, unknown> }): unknown;
}

/** Events with no account (e.g., a health check) are grouped under one demo device. */
const SERVER_DEVICE_ID = 'minders-pay-server';

export class AmplitudeTracker implements IAnalyticsDestination {
  constructor(private readonly sink: AmplitudeEventSink) {}

  /** The account id becomes the user id; the other properties are ids, amounts and types only. */
  track(event: AnalyticsEvent, properties: AnalyticsProperties): void {
    const accountId = properties.accountId;
    this.sink.track({
      event_type: event,
      ...(typeof accountId === 'string' ? { user_id: accountId } : { device_id: SERVER_DEVICE_ID }),
      event_properties: properties,
    });
  }
}
