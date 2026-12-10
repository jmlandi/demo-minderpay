/**
 * What it is: analytics implementation that writes each event as one JSON line on the console.
 * Why it exists: see events happening during the demo, without needing an account in an external tool.
 * Used by: analyticsWiring.ts and container.ts (stands in for Amplitude while it is in dry run).
 */
import type { AnalyticsEvent, AnalyticsProperties, IAnalyticsDestination } from './IAnalyticsTracker.ts';

export class ConsoleTracker implements IAnalyticsDestination {
  /** `log` receives each line; a workspace passes a no-op so its dry-run events stay off the server console. */
  constructor(private readonly log: (line: string) => void = console.log) {}

  /** Records the event in a structured format (one JSON line = easy to filter with grep/jq). */
  track(event: AnalyticsEvent, properties: AnalyticsProperties): void {
    this.log(JSON.stringify({ type: 'analytics', event, properties, timestamp: new Date().toISOString() }));
  }
}
