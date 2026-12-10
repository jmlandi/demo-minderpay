/**
 * What it is: sends each product event to several trackers (e.g., Amplitude and Braze).
 * Why it exists: services take one IAnalyticsTracker; this lets one event reach every vendor without changing services.
 *   A failing tracker is logged by type and does not stop the others or the request.
 * Used by: analyticsWiring.ts.
 */
import type { AnalyticsEvent, AnalyticsProperties, IAnalyticsTracker } from './IAnalyticsTracker.ts';

export class CompositeTracker implements IAnalyticsTracker {
  constructor(private readonly trackers: IAnalyticsTracker[]) {}

  track(event: AnalyticsEvent, properties: AnalyticsProperties): void {
    for (const tracker of this.trackers) {
      try {
        tracker.track(event, properties);
      } catch (error) {
        console.warn(`[analytics] tracker failed: ${error instanceof Error ? error.name : 'error'}`);
      }
    }
  }
}
