/**
 * What it is: contract for recording product events (analytics).
 * Why it exists: services fire events without knowing where they go. The event names and their properties come
 *   from the tracking plan, so a typo or a missing property fails the type check.
 * Used by: services and controllers (IAnalyticsTracker); one class per provider (IAnalyticsDestination).
 */
import type { z } from 'zod';
import type { TRACKING_PLAN } from './trackingPlan.ts';

/** Events listed in the tracking plan. */
export type AnalyticsEvent = keyof typeof TRACKING_PLAN;

/** The exact properties one event takes, as written in the tracking plan. */
export type EventProperties<E extends AnalyticsEvent> = z.input<(typeof TRACKING_PLAN)[E]['properties']>;

/** Simple values, easy to send to any analytics tool. `undefined` means an optional property that was left out. */
export type AnalyticsProperties = Record<string, string | number | boolean | null | undefined>;

/** What the app calls. */
export interface IAnalyticsTracker {
  track<E extends AnalyticsEvent>(event: E, properties: EventProperties<E>): void;
}

/** What a provider implements. It only receives events that already passed the tracking plan. */
export interface IAnalyticsDestination {
  track(event: AnalyticsEvent, properties: AnalyticsProperties): void;
}
