/**
 * What it is: builds the analytics pieces from the vendor keys: product events (Amplitude or console, plus Braze
 *   and AirBridge) and Amplitude agent telemetry.
 * Why it exists: every vendor runs in dry run when its key is empty (the default): the request is built and printed,
 *   nothing is sent. With a key, that vendor gets the events. Only server.ts calls this.
 * Used by: server.ts.
 */
import { AIConfig, AmplitudeAI, ContentMode } from '@amplitude/ai';
import { createInstance } from '@amplitude/analytics-node';
import { AmplitudeAgentTelemetry } from './AmplitudeAgentTelemetry.ts';
import { AirBridgeTracker } from './AirBridgeTracker.ts';
import { AmplitudeTracker } from './AmplitudeTracker.ts';
import type { IAgentTelemetry } from './AgentTelemetry.ts';
import { BrazeTracker } from './BrazeTracker.ts';
import { CompositeTracker } from './CompositeTracker.ts';
import { ConsoleTracker } from './ConsoleTracker.ts';
import type { IAnalyticsTracker } from './IAnalyticsTracker.ts';
import type { HttpPost } from './httpPost.ts';

export interface AnalyticsOptions {
  amplitude: { apiKey: string; serverZone: 'US' | 'EU' };
  braze: { apiKey: string; endpoint: string };
  airbridge: { apiToken: string; appName: string; packageName: string };
  /** Claude model id, reported on the LLM calls. */
  model: string;
  /** Sends the vendor requests; tests replace it. Defaults to fetch. */
  post?: HttpPost;
  /** Where dry-run lines go; defaults to console.log. */
  log?: (line: string) => void;
}

export interface AnalyticsWiring {
  /** Product events (pix_sent, charge_paid...) to every configured vendor. */
  tracker: IAnalyticsTracker;
  /** Agent turns (tool calls, model calls, fallbacks). Amplitude only. */
  telemetry: IAgentTelemetry;
  /** Sends what is still queued in every vendor; call it before the process exits. */
  shutdown(): Promise<void>;
}

/** Builds the analytics wiring. Each vendor is dry run when its key is empty; live when it has one. */
export function createAnalyticsWiring({
  amplitude,
  braze,
  airbridge,
  model,
  post,
  log,
}: AnalyticsOptions): AnalyticsWiring {
  const amplitudeLive = amplitude.apiKey.length > 0;
  const amplitudeClient = createInstance();
  if (amplitudeLive) {
    amplitudeClient.init(amplitude.apiKey, { serverZone: amplitude.serverZone });
  }
  const ai = new AmplitudeAI({
    amplitude: amplitudeClient,
    // metadata_only: message text, tool inputs and outputs never leave the app.
    config: new AIConfig({ contentMode: ContentMode.METADATA_ONLY, redactPii: true, dryRun: !amplitudeLive }),
  });
  const brazeTracker = new BrazeTracker({ ...braze, post, log });
  const airbridgeTracker = new AirBridgeTracker({ ...airbridge, post, log });
  const amplitudeTracker: IAnalyticsTracker = amplitudeLive
    ? new AmplitudeTracker(amplitudeClient)
    : new ConsoleTracker();

  return {
    tracker: new CompositeTracker([amplitudeTracker, brazeTracker, airbridgeTracker]),
    // Dry run when Amplitude has no key: the SDK prints the agent events instead of sending them.
    telemetry: new AmplitudeAgentTelemetry(ai, 'anthropic', model),
    shutdown: async () => {
      await Promise.all([amplitudeClient.flush().promise, brazeTracker.flush(), airbridgeTracker.flush()]);
    },
  };
}
