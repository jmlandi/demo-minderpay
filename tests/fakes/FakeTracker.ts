/**
 * What it is: "recorder" analytics for tests — keeps the events in a list instead of printing them.
 * Why it exists: lets us check "did the service fire the right event, without personal data?". It also fails
 *   the test when an event doesn't match the tracking plan (the app would silently drop it).
 * Used by: unit and integration tests.
 */
import type {
  AnalyticsEvent,
  AnalyticsProperties,
  EventProperties,
  IAnalyticsTracker,
} from '../../src/analytics/IAnalyticsTracker.ts';
import { TRACKING_PLAN } from '../../src/analytics/trackingPlan.ts';

export class FakeTracker implements IAnalyticsTracker {
  readonly events: { event: AnalyticsEvent; properties: AnalyticsProperties }[] = [];

  track<E extends AnalyticsEvent>(event: E, properties: EventProperties<E>): void {
    TRACKING_PLAN[event].properties.parse(properties);
    this.events.push({ event, properties: properties as AnalyticsProperties });
  }
}
