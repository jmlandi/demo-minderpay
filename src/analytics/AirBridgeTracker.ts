/**
 * What it is: sends product events to AirBridge as server-to-server in-app events.
 * Why it exists: AirBridge is the attribution tool the demo shows; each product event becomes an in-app goal.
 *   Without an AIRBRIDGE_API_TOKEN it runs in dry run: the request body is printed and nothing is sent.
 * Used by: analyticsWiring.ts (product events only).
 *
 * Note: the docs' example path ends in `/mobile-app/9360`; the meaning of `9360` is not explained there.
 *   It is kept as in the example and must be confirmed before a live test.
 */
import type { AnalyticsEvent, AnalyticsProperties, IAnalyticsDestination } from './IAnalyticsTracker.ts';
import { fetchPost, type HttpPost } from './httpPost.ts';

const AIRBRIDGE_BASE_URL = 'https://api.airbridge.io';
const IN_APP_PATH_SUFFIX = 'mobile-app/9360';

export interface AirBridgeOptions {
  /** AirBridge API token (Settings > Tokens). Empty = dry run. */
  apiToken: string;
  /** Airbridge app name (its unique id, used in the URL). */
  appName: string;
  /** Package name of the demo app the events are attributed to. */
  packageName: string;
  /** Sends the request; defaults to fetch. Tests replace it. */
  post?: HttpPost;
  /** Where dry-run lines go; defaults to console.log. */
  log?: (line: string) => void;
  /** Debug mode: also logs each live request body and the response status (never the token). */
  debug?: boolean;
}

export class AirBridgeTracker implements IAnalyticsDestination {
  private readonly pending = new Set<Promise<void>>();
  private readonly post: HttpPost;
  private readonly log: (line: string) => void;

  constructor(private readonly options: AirBridgeOptions) {
    this.post = options.post ?? fetchPost;
    this.log = options.log ?? ((line) => console.log(line));
  }

  /** AirBridge attributes by externalUserID, so events without an account id are skipped. */
  track(event: AnalyticsEvent, properties: AnalyticsProperties): void {
    const accountId = properties.accountId;
    if (typeof accountId !== 'string') return;
    const url = `${AIRBRIDGE_BASE_URL}/events/v2/apps/${encodeURIComponent(this.options.appName)}/${IN_APP_PATH_SUFFIX}`;
    const body = JSON.stringify({
      user: { externalUserID: accountId },
      app: { packageName: this.options.packageName },
      eventData: { goal: { category: event, customAttributes: properties } },
    });

    if (!this.options.apiToken) {
      this.log(JSON.stringify({ type: 'dry_run', vendor: 'airbridge', url, body: JSON.parse(body) }));
      return;
    }
    // Debug: the request body goes to the log, the Authorization header never does.
    if (this.options.debug) this.log(JSON.stringify({ type: 'debug_request', vendor: 'airbridge', url, body: JSON.parse(body) }));
    const request = this.post(url, {
      headers: { Authorization: `Bearer ${this.options.apiToken}`, 'Content-Type': 'application/json' },
      body,
    })
      .then((response) => {
        if (this.options.debug) this.log(JSON.stringify({ type: 'debug_response', vendor: 'airbridge', status: response.status }));
        if (!response.ok) this.log(JSON.stringify({ type: 'vendor_error', vendor: 'airbridge', status: response.status }));
      })
      .catch((error: unknown) => {
        this.log(JSON.stringify({ type: 'vendor_error', vendor: 'airbridge', error: errorName(error) }));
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
