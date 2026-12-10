/**
 * What it is: tests of the debug mode of the Braze and AirBridge trackers (ANALYTICS_DEBUG=true).
 * Why it exists: checks that debug mode logs each live request body and response status, that it never logs the
 *   API key or token, and that the default (debug off) stays silent. No test touches the network.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { AirBridgeTracker } from '../../../src/analytics/AirBridgeTracker.ts';
import { BrazeTracker } from '../../../src/analytics/BrazeTracker.ts';
import type { HttpPost, PostResponse } from '../../../src/analytics/httpPost.ts';

const BRAZE_KEY = 'braze-secret-key-123';
const AIRBRIDGE_TOKEN = 'airbridge-secret-token-456';
const PIX_PROPERTIES = { accountId: '11111111-1111-4111-8111-111111111111', amountCents: 1500 };

/** Answers every request with the given status. */
function answering(status: number): HttpPost {
  return async (): Promise<PostResponse> => ({ ok: status >= 200 && status < 300, status });
}

function parseLines(lines: string[]) {
  return lines.map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('debug mode of the vendor trackers', () => {
  it('Braze debug: logs the request body and the response status, never the key', async () => {
    const lines: string[] = [];
    const tracker = new BrazeTracker({
      apiKey: BRAZE_KEY,
      endpoint: 'https://rest.iad-01.braze.com',
      post: answering(201),
      log: (line) => lines.push(line),
      debug: true,
    });
    tracker.track('pix_sent', PIX_PROPERTIES);
    await tracker.flush();

    const entries = parseLines(lines);
    expect(entries.map((entry) => entry.type)).toEqual(['debug_request', 'debug_response']);
    expect(entries[0]).toMatchObject({ vendor: 'braze', url: 'https://rest.iad-01.braze.com/users/track' });
    expect(entries[1]).toMatchObject({ vendor: 'braze', status: 201 });
    expect(lines.join('\n')).not.toContain(BRAZE_KEY);
  });

  it('AirBridge debug: logs the request body and the response status, never the token', async () => {
    const lines: string[] = [];
    const tracker = new AirBridgeTracker({
      apiToken: AIRBRIDGE_TOKEN,
      appName: 'minders-pay',
      packageName: 'com.minders.pay.demo',
      post: answering(200),
      log: (line) => lines.push(line),
      debug: true,
    });
    tracker.track('charge_paid', { accountId: '33333333-3333-4333-8333-333333333333', amountCents: 9900 });
    await tracker.flush();

    const entries = parseLines(lines);
    expect(entries.map((entry) => entry.type)).toEqual(['debug_request', 'debug_response']);
    expect(entries[1]).toMatchObject({ vendor: 'airbridge', status: 200 });
    expect(lines.join('\n')).not.toContain(AIRBRIDGE_TOKEN);
  });

  it('debug off (default): a live request logs nothing', async () => {
    const lines: string[] = [];
    const tracker = new BrazeTracker({
      apiKey: BRAZE_KEY,
      endpoint: 'https://rest.iad-01.braze.com',
      post: answering(200),
      log: (line) => lines.push(line),
    });
    tracker.track('pix_sent', PIX_PROPERTIES);
    await tracker.flush();

    expect(lines).toEqual([]);
  });

  it('debug on: a failed status is still reported as a vendor error after the debug response line', async () => {
    const lines: string[] = [];
    const tracker = new AirBridgeTracker({
      apiToken: AIRBRIDGE_TOKEN,
      appName: 'minders-pay',
      packageName: 'com.minders.pay.demo',
      post: answering(401),
      log: (line) => lines.push(line),
      debug: true,
    });
    tracker.track('pix_sent', PIX_PROPERTIES);
    await tracker.flush();

    expect(parseLines(lines).map((entry) => entry.type)).toEqual(['debug_request', 'debug_response', 'vendor_error']);
  });
});
