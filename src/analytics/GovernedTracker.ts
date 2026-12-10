/**
 * What it is: the one tracker the app calls. It checks each event against the tracking plan, then sends it to
 *   the providers that subscribe to its category.
 * Why it exists: governance in one place. No provider can receive an unknown event, an extra property or free text.
 *   A rejected event is logged by name and field (never by value) and dropped, so it can't break a payment.
 * Used by: analyticsWiring.ts.
 */
import { CompositeTracker } from './CompositeTracker.ts';
import type {
  AnalyticsEvent,
  AnalyticsProperties,
  EventProperties,
  IAnalyticsDestination,
  IAnalyticsTracker,
} from './IAnalyticsTracker.ts';
import { DESTINATION_ROUTES, type DestinationName, type EventCategory, TRACKING_PLAN } from './trackingPlan.ts';

export class GovernedTracker implements IAnalyticsTracker {
  private readonly fanOut: CompositeTracker;

  constructor(
    destinations: Partial<Record<DestinationName, IAnalyticsDestination>>,
    private readonly log: (line: string) => void = (line) => console.warn(line),
  ) {
    const routed = Object.entries(destinations).map(([name, destination]) =>
      onlyCategories(destination, DESTINATION_ROUTES[name as DestinationName]),
    );
    this.fanOut = new CompositeTracker(routed);
  }

  track<E extends AnalyticsEvent>(event: E, properties: EventProperties<E>): void {
    const entry = Object.hasOwn(TRACKING_PLAN, event) ? TRACKING_PLAN[event] : undefined;
    const result = entry?.properties.safeParse(properties);
    if (!result?.success) {
      const fields = result?.error.issues.map((issue) => issue.path.join('.') || issue.code) ?? ['unknown_event'];
      this.log(JSON.stringify({ type: 'analytics_rejected', event, fields }));
      return;
    }
    this.fanOut.track(event, result.data as AnalyticsProperties);
  }
}

/** Passes on only the events whose category the provider subscribes to. */
function onlyCategories(destination: IAnalyticsDestination, categories: readonly EventCategory[]): IAnalyticsDestination {
  return {
    track(event, properties) {
      if (categories.includes(TRACKING_PLAN[event].category)) destination.track(event, properties);
    },
  };
}
