/**
 * What it is: sends each product event to several trackers (e.g., Amplitude and Braze).
 * Why it exists: one event reaches every vendor without the services knowing how many there are.
 *   A failing tracker is logged by type and does not stop the others or the request.
 * Used by: GovernedTracker.
 */
import type { AnalyticsEvent, AnalyticsProperties, IAnalyticsDestination } from './IAnalyticsTracker.ts';

export class CompositeTracker implements IAnalyticsDestination {
  constructor(private readonly trackers: IAnalyticsDestination[]) {}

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
