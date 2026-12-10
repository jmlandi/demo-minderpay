/**
 * What it is: tests of the Braze and AirBridge trackers, the fan-out tracker and the wiring's dry-run default.
 * Why it exists: checks each vendor's request (URL, auth header, body) with a fake sender, that an empty key sends
 *   nothing, and that one failing vendor doesn't stop the others. No test touches the network.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AirBridgeTracker } from '../../../src/analytics/AirBridgeTracker.ts';
import { BrazeTracker } from '../../../src/analytics/BrazeTracker.ts';
import { CompositeTracker } from '../../../src/analytics/CompositeTracker.ts';
import { createAnalyticsWiring } from '../../../src/analytics/analyticsWiring.ts';
import type { IAnalyticsDestination } from '../../../src/analytics/IAnalyticsTracker.ts';
import type { HttpPost, PostRequest, PostResponse } from '../../../src/analytics/httpPost.ts';

interface SentRequest {
  url: string;
  request: PostRequest;
}

/** Records every request and answers with the given status (or fails with the given error). */
function fakePost(status = 200, failWith?: Error) {
  const sent: SentRequest[] = [];
  const post: HttpPost = async (url, request): Promise<PostResponse> => {
    sent.push({ url, request });
    if (failWith) throw failWith;
    return { ok: status >= 200 && status < 300, status };
  };
  return { sent, post };
}

const PIX_PROPERTIES = { accountId: '11111111-1111-4111-8111-111111111111', transactionId: '22222222-2222-4222-8222-222222222222', amountCents: 1500, isInternal: false };
const CHARGE_PROPERTIES = {
  accountId: '33333333-3333-4333-8333-333333333333',
  chargeId: '44444444-4444-4444-8444-444444444444',
  method: 'PIX' as const,
  installments: 1,
  amountCents: 9900,
  feeCents: 99,
};

describe('BrazeTracker', () => {
  it('posts a custom event to /users/track with the bearer key and the account as external_id', async () => {
    const { sent, post } = fakePost();
    const tracker = new BrazeTracker({ apiKey: 'braze-key', endpoint: 'https://rest.iad-01.braze.com', post });
    tracker.track('pix_sent', PIX_PROPERTIES);
    await tracker.flush();

    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe('https://rest.iad-01.braze.com/users/track');
    expect(sent[0]?.request.headers.Authorization).toBe('Bearer braze-key');
    const body = JSON.parse(sent[0]?.request.body ?? '{}') as { events: Record<string, unknown>[] };
    expect(body.events[0]).toMatchObject({ external_id: '11111111-1111-4111-8111-111111111111', name: 'pix_sent', properties: PIX_PROPERTIES });
  });

  it('with no key, sends nothing and prints the request as a dry run', () => {
    const { sent, post } = fakePost();
    const lines: string[] = [];
    const tracker = new BrazeTracker({ apiKey: '', endpoint: 'https://rest.iad-01.braze.com', post, log: (l) => lines.push(l) });
    tracker.track('pix_sent', PIX_PROPERTIES);

    expect(sent).toHaveLength(0);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ type: 'dry_run', vendor: 'braze' });
  });

  it('skips events without an account id (Braze needs one to identify the user)', async () => {
    const { sent, post } = fakePost();
    const tracker = new BrazeTracker({ apiKey: 'k', endpoint: 'https://rest.iad-01.braze.com', post });
    tracker.track('agent_summary_requested', { period: '7d' });
    await tracker.flush();

    expect(sent).toHaveLength(0);
  });

  it('logs a failed request by error type and does not throw', async () => {
    const { post } = fakePost(200, new TypeError('socket hang up'));
    const lines: string[] = [];
    const tracker = new BrazeTracker({ apiKey: 'k', endpoint: 'https://rest.iad-01.braze.com', post, log: (l) => lines.push(l) });
    expect(() => tracker.track('pix_sent', PIX_PROPERTIES)).not.toThrow();
    await tracker.flush();

    expect(lines.map((l) => JSON.parse(l) as { error?: string })).toEqual([
      expect.objectContaining({ type: 'vendor_error', vendor: 'braze', error: 'TypeError' }),
    ]);
  });
});

describe('AirBridgeTracker', () => {
  it('posts an in-app event to the app URL with the bearer token and the account as externalUserID', async () => {
    const { sent, post } = fakePost();
    const tracker = new AirBridgeTracker({
      apiToken: 'ab-token',
      appName: 'minders-pay',
      packageName: 'com.minders.pay.demo',
      post,
    });
    tracker.track('pix_sent', PIX_PROPERTIES);
    await tracker.flush();

    expect(sent[0]?.url).toBe('https://api.airbridge.io/events/v2/apps/minders-pay/mobile-app/9360');
    expect(sent[0]?.request.headers.Authorization).toBe('Bearer ab-token');
    const body = JSON.parse(sent[0]?.request.body ?? '{}') as Record<string, unknown>;
    expect(body).toMatchObject({
      user: { externalUserID: '11111111-1111-4111-8111-111111111111' },
      app: { packageName: 'com.minders.pay.demo' },
      eventData: { goal: { category: 'pix_sent', customAttributes: PIX_PROPERTIES } },
    });
  });

  it('with no token, sends nothing and prints the request as a dry run', () => {
    const { sent, post } = fakePost();
    const lines: string[] = [];
    const tracker = new AirBridgeTracker({ apiToken: '', appName: '', packageName: 'p', post, log: (l) => lines.push(l) });
    tracker.track('pix_sent', PIX_PROPERTIES);

    expect(sent).toHaveLength(0);
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ type: 'dry_run', vendor: 'airbridge' });
  });

  it('logs a rejected request by status code only', async () => {
    const { post } = fakePost(401);
    const lines: string[] = [];
    const tracker = new AirBridgeTracker({ apiToken: 't', appName: 'a', packageName: 'p', post, log: (l) => lines.push(l) });
    tracker.track('pix_sent', PIX_PROPERTIES);
    await tracker.flush();

    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ type: 'vendor_error', vendor: 'airbridge', status: 401 });
  });
});

describe('CompositeTracker', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the event to every tracker, even when one of them throws', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const seen: string[] = [];
    const broken: IAnalyticsDestination = {
      track: () => {
        throw new Error('down');
      },
    };
    const working: IAnalyticsDestination = { track: (event) => void seen.push(event) };
    new CompositeTracker([broken, working]).track('pix_sent', PIX_PROPERTIES);

    expect(seen).toEqual(['pix_sent']);
  });
});

/** Wiring options with every vendor key empty (dry run), plus optional overrides. */
function wiringOptions(
  overrides: { brazeKey?: string; airbridgeToken?: string; dryRun?: boolean; post?: HttpPost; log?: (l: string) => void } = {},
) {
  return {
    dryRun: overrides.dryRun,
    amplitude: { apiKey: '', serverZone: 'US' as const },
    braze: { apiKey: overrides.brazeKey ?? '', endpoint: 'https://rest.iad-01.braze.com' },
    airbridge: { apiToken: overrides.airbridgeToken ?? '', appName: 'minders-pay', packageName: 'com.minders.pay.demo' },
    post: overrides.post,
    log: overrides.log,
  };
}

describe('createAnalyticsWiring (dry run by default)', () => {
  it('with every key empty, sends no vendor request and prints the Braze and AirBridge dry runs', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { sent, post } = fakePost();
    const lines: string[] = [];
    const wiring = createAnalyticsWiring(wiringOptions({ post, log: (l) => lines.push(l) }));
    wiring.tracker.track('pix_sent', PIX_PROPERTIES);
    await wiring.shutdown();

    expect(sent).toHaveLength(0);
    expect(lines.map((l) => (JSON.parse(l) as { vendor?: string }).vendor).filter((v) => v !== undefined)).toEqual(['braze', 'airbridge']);
  });

  it('with Braze and AirBridge keys but DRY_RUN on (default), still sends nothing', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { sent, post } = fakePost();
    const wiring = createAnalyticsWiring(wiringOptions({ brazeKey: 'braze-key', airbridgeToken: 'ab-token', post }));
    wiring.tracker.track('charge_paid', CHARGE_PROPERTIES);
    await wiring.shutdown();

    expect(sent).toHaveLength(0);
  });

  it('with DRY_RUN off and Braze and AirBridge keys, sends the product event to both', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { sent, post } = fakePost();
    const wiring = createAnalyticsWiring(
      wiringOptions({ brazeKey: 'braze-key', airbridgeToken: 'ab-token', dryRun: false, post }),
    );
    wiring.tracker.track('charge_paid', CHARGE_PROPERTIES);
    await wiring.shutdown();

    expect(sent.map((s) => s.url).sort()).toEqual([
      'https://api.airbridge.io/events/v2/apps/minders-pay/mobile-app/9360',
      'https://rest.iad-01.braze.com/users/track',
    ]);
  });

  it('with DRY_RUN off but no key for a vendor, that vendor stays in dry run', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { sent, post } = fakePost();
    const lines: string[] = [];
    const wiring = createAnalyticsWiring(
      wiringOptions({ brazeKey: 'braze-key', dryRun: false, post, log: (l) => lines.push(l) }),
    );
    wiring.tracker.track('charge_paid', CHARGE_PROPERTIES);
    await wiring.shutdown();

    expect(sent.map((s) => s.url)).toEqual(['https://rest.iad-01.braze.com/users/track']);
    expect(lines.map((l) => (JSON.parse(l) as { vendor?: string }).vendor).filter((v) => v !== undefined)).toEqual(['airbridge']);
  });
});
