/**
 * What it is: sends product events to Braze as custom events (POST /users/track on the instance's REST endpoint).
 * Why it exists: Braze is the messaging tool the demo shows; the same product events feed it the user's activity.
 *   Without a BRAZE_API_KEY it runs in dry run: the request body is printed and nothing is sent.
 * Used by: analyticsWiring.ts (product events only; agent telemetry stays in Amplitude).
 */
import type { AnalyticsEvent, AnalyticsProperties, IAnalyticsDestination } from './IAnalyticsTracker.ts';
import { fetchPost, type HttpPost } from './httpPost.ts';

export interface BrazeOptions {
  /** Braze REST API key with the users.track permission. Empty = dry run. */
  apiKey: string;
  /** REST endpoint of the workspace's instance, e.g. https://rest.iad-01.braze.com (no trailing slash). */
  endpoint: string;
  /** Sends the request; defaults to fetch. Tests replace it. */
  post?: HttpPost;
  /** Where dry-run lines go; defaults to console.log. */
  log?: (line: string) => void;
  /** Debug mode: also logs each live request body and the response status (never the key). */
  debug?: boolean;
}

export class BrazeTracker implements IAnalyticsDestination {
  private readonly pending = new Set<Promise<void>>();
  private readonly post: HttpPost;
  private readonly log: (line: string) => void;

  constructor(private readonly options: BrazeOptions) {
    this.post = options.post ?? fetchPost;
    this.log = options.log ?? ((line) => console.log(line));
  }

  /** Braze identifies users by external_id, so events without an account id are skipped. */
  track(event: AnalyticsEvent, properties: AnalyticsProperties): void {
    const accountId = properties.accountId;
    if (typeof accountId !== 'string') return;
    const body = JSON.stringify({
      events: [{ external_id: accountId, name: event, time: new Date().toISOString(), properties }],
    });

    if (!this.options.apiKey) {
      this.log(JSON.stringify({ type: 'dry_run', vendor: 'braze', path: '/users/track', body: JSON.parse(body) }));
      return;
    }
    const url = `${this.options.endpoint}/users/track`;
    // Debug: the request body goes to the log, the Authorization header never does.
    if (this.options.debug) this.log(JSON.stringify({ type: 'debug_request', vendor: 'braze', url, body: JSON.parse(body) }));
    const request = this.post(url, {
      headers: { Authorization: `Bearer ${this.options.apiKey}`, 'Content-Type': 'application/json' },
      body,
    })
      .then((response) => {
        if (this.options.debug) this.log(JSON.stringify({ type: 'debug_response', vendor: 'braze', status: response.status }));
        if (!response.ok) this.log(JSON.stringify({ type: 'vendor_error', vendor: 'braze', status: response.status }));
      })
      .catch((error: unknown) => {
        this.log(JSON.stringify({ type: 'vendor_error', vendor: 'braze', error: errorName(error) }));
      });
    this.pending.add(request);
    void request.finally(() => this.pending.delete(request));
  }

  /** Waits for the requests still in flight (called on shutdown). */
  async flush(): Promise<void> {
    await Promise.all([...this.pending]);
  }
}

/** Error type only, never the message (which could echo data). */
function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'error';
}
