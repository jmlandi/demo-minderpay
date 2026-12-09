/**
 * What it is: "recorder" analytics for tests — keeps the events in a list instead of printing them.
 * Why it exists: lets us check "did the service fire the right event, without personal data?".
 * Used by: unit and integration tests.
 */
import type {
  AnalyticsEvent,
  AnalyticsProperties,
  IAnalyticsTracker,
} from '../../src/analytics/IAnalyticsTracker.ts';

export class FakeTracker implements IAnalyticsTracker {
  readonly events: { event: AnalyticsEvent; properties: AnalyticsProperties }[] = [];

  track(event: AnalyticsEvent, properties: AnalyticsProperties): void {
    this.events.push({ event, properties });
  }
}
