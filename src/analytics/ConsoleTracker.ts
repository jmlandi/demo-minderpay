/**
 * What it is: analytics implementation that writes each event as one JSON line on the console.
 * Why it exists: see events happening during the demo, without needing an account in an external tool.
 * Used by: analyticsWiring.ts and container.ts (stands in for Amplitude while it is in dry run).
 */
import { productSessionFor } from './AmplitudeTracker.ts';
import type { AnalyticsEvent, AnalyticsProperties, IAnalyticsDestination } from './IAnalyticsTracker.ts';
import type { ProductSessions } from './ProductSessions.ts';

export class ConsoleTracker implements IAnalyticsDestination {
  /**
   * `log` receives each line; a workspace passes a no-op so its dry-run events stay off the server console.
   * With `sessions`, the line of a signed-in account also shows the `session_id` Amplitude would get.
   */
  constructor(
    private readonly log: (line: string) => void = console.log,
    private readonly sessions?: ProductSessions,
  ) {}

  /** Records the event in a structured format (one JSON line = easy to filter with grep/jq). */
  track(event: AnalyticsEvent, properties: AnalyticsProperties): void {
    const accountId = properties.accountId;
    const session = this.sessions && typeof accountId === 'string' ? productSessionFor(this.sessions, event, accountId) : null;
    this.log(
      JSON.stringify({
        type: 'analytics',
        event,
        properties,
        ...(session ? { session_id: session.sessionId } : {}),
        timestamp: new Date().toISOString(),
      }),
    );
    session?.close();
  }
}
