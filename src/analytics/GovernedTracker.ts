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

/**
 * Watches what the tracker accepts and rejects (the live screen uses it). It gets field names and destination names
 *   only, never a value. A failing observer is logged as one fixed line and never stops the tracking.
 */
export interface AnalyticsObserver {
  accepted(event: AnalyticsEvent, properties: AnalyticsProperties, destinations: DestinationName[]): void;
  rejected(event: string, fields: string[]): void;
}

export class GovernedTracker implements IAnalyticsTracker {
  private readonly fanOut: CompositeTracker;
  private readonly providerNames: DestinationName[];

  constructor(
    destinations: Partial<Record<DestinationName, IAnalyticsDestination>>,
    private readonly log: (line: string) => void = (line) => console.warn(line),
    private readonly observer?: AnalyticsObserver,
  ) {
    this.providerNames = Object.keys(destinations) as DestinationName[];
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
      this.observe(() => this.observer?.rejected(event, fields));
      return;
    }
    const accepted = result.data as AnalyticsProperties;
    this.observe(() => this.observer?.accepted(event, accepted, this.destinationsOf(event)));
    this.fanOut.track(event, accepted);
  }

  /** The providers that subscribe to the category of this event. */
  private destinationsOf(event: AnalyticsEvent): DestinationName[] {
    const category = TRACKING_PLAN[event].category;
    return this.providerNames.filter((name) => DESTINATION_ROUTES[name].includes(category));
  }

  /** Runs one observer call; an error only leaves the fixed line behind. */
  private observe(call: () => void): void {
    try {
      call();
    } catch {
      this.log('[analytics] observer failed');
    }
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
