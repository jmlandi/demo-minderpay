/**
 * What it is: tests of the live (DRY_RUN off) branches of createAnalyticsWiring for Amplitude:
 * the product client, the agent telemetry client, the verbose log level, and the shutdown flush.
 * Why it exists: the dry-run tests in vendors.test.ts never create a live Amplitude client.
 * The Amplitude SDK is replaced by a fake, so nothing leaves this machine.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnalyticsWiring } from '../../../src/analytics/analyticsWiring.ts';
import type { HttpPost } from '../../../src/analytics/httpPost.ts';

interface FakeAmplitudeClient {
  init: ReturnType<typeof vi.fn>;
  track: ReturnType<typeof vi.fn>;
  flush: ReturnType<typeof vi.fn>;
}

const { createInstance, clients } = vi.hoisted(() => {
  const clients: FakeAmplitudeClient[] = [];
  const createInstance = vi.fn((): FakeAmplitudeClient => {
    const client: FakeAmplitudeClient = {
      init: vi.fn(),
      track: vi.fn(),
      flush: vi.fn(() => ({ promise: Promise.resolve() })),
    };
    clients.push(client);
    return client;
  });
  return { createInstance, clients };
});

vi.mock('@amplitude/analytics-node', () => ({
  createInstance,
  Types: { LogLevel: { None: 0, Error: 1, Warn: 2, Info: 3, Verbose: 4, Debug: 5 } },
}));

const LOG_LEVEL_NONE = 0;
const LOG_LEVEL_VERBOSE = 4;

const noopPost: HttpPost = async () => ({ ok: true, status: 200 });

function liveOptions(overrides: { aiApiKey?: string; debug?: boolean } = {}) {
  return {
    dryRun: false,
    debug: overrides.debug ?? false,
    amplitude: {
      apiKey: 'amp-product-key',
      aiApiKey: overrides.aiApiKey,
      serverZone: 'EU' as const,
    },
    braze: { apiKey: '', endpoint: 'https://rest.iad-01.braze.com' },
    airbridge: { apiToken: '', appName: 'minders-pay', packageName: 'com.minders.pay.demo' },
    post: noopPost,
    log: () => undefined,
  };
}

describe('createAnalyticsWiring: live Amplitude', () => {
  beforeEach(() => {
    clients.length = 0;
    createInstance.mockClear();
  });

  it('with DRY_RUN off and a product key, initialises the product client and sends product events to it', () => {
    const wiring = createAnalyticsWiring(liveOptions());
    const [productClient] = clients;

    expect(productClient?.init).toHaveBeenCalledWith('amp-product-key', {
      serverZone: 'EU',
      logLevel: LOG_LEVEL_NONE,
    });

    wiring.tracker.track('pix_sent', {
      accountId: '11111111-1111-4111-8111-111111111111',
      transactionId: '22222222-2222-4222-8222-222222222222',
      amountCents: 1500,
      isInternal: false,
    });

    expect(productClient?.track).toHaveBeenCalledWith(
      expect.objectContaining({ event_type: 'pix_sent', user_id: '11111111-1111-4111-8111-111111111111' }),
    );
  });

  it('with a separate AI key, initialises a second client for agent telemetry', () => {
    createAnalyticsWiring(liveOptions({ aiApiKey: 'amp-ai-key' }));

    expect(clients).toHaveLength(2);
    expect(clients[1]?.init).toHaveBeenCalledWith('amp-ai-key', {
      serverZone: 'EU',
      logLevel: LOG_LEVEL_NONE,
    });
  });

  it('with no AI key, the telemetry client uses the product key', () => {
    createAnalyticsWiring(liveOptions({ aiApiKey: '' }));

    expect(clients).toHaveLength(2);
    expect(clients[1]?.init).toHaveBeenCalledWith('amp-product-key', {
      serverZone: 'EU',
      logLevel: LOG_LEVEL_NONE,
    });
  });

  it('debug mode turns on verbose Amplitude logs', () => {
    createAnalyticsWiring(liveOptions({ debug: true, aiApiKey: 'amp-ai-key' }));

    expect(clients[0]?.init).toHaveBeenCalledWith('amp-product-key', {
      serverZone: 'EU',
      logLevel: LOG_LEVEL_VERBOSE,
    });
    expect(clients[1]?.init).toHaveBeenCalledWith('amp-ai-key', {
      serverZone: 'EU',
      logLevel: LOG_LEVEL_VERBOSE,
    });
  });

  it('shutdown flushes every Amplitude client that was created', async () => {
    const wiring = createAnalyticsWiring(liveOptions({ aiApiKey: 'amp-ai-key' }));

    await wiring.shutdown();

    for (const client of clients) {
      expect(client.flush).toHaveBeenCalledTimes(1);
    }
  });

  it('with DRY_RUN off but no product key, product events are printed instead of sent to Amplitude', () => {
    const options = liveOptions();
    const wiring = createAnalyticsWiring({ ...options, amplitude: { ...options.amplitude, apiKey: '' } });

    expect(clients[0]?.init).not.toHaveBeenCalled();
    wiring.tracker.track('pix_sent', {
      accountId: '11111111-1111-4111-8111-111111111111',
      transactionId: '22222222-2222-4222-8222-222222222222',
      amountCents: 1500,
      isInternal: false,
    });
    expect(clients[0]?.track).not.toHaveBeenCalled();
  });
});
