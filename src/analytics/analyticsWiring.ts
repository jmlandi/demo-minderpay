/**
 * What it is: builds the analytics pieces from the vendor keys: product events (Amplitude or console, plus Braze
 *   and AirBridge) and Amplitude agent telemetry.
 * Why it exists: every vendor runs in dry run when its key is empty (the default): the request is built and printed,
 *   nothing is sent. With a key, that vendor gets the events. ANALYTICS_DEBUG=true turns on each SDK's debug logs too.
 *   Chat text is part of agent telemetry only when it is really sent: a dry run prints its events, and chat text
 *   must never reach the logs.
 * Used by: server.ts (local mode) and WorkspaceAnalytics.ts (web mode).
 */
import { AIConfig, AmplitudeAI, ContentMode } from '@amplitude/ai';
import { createInstance, Types } from '@amplitude/analytics-node';
import { type AgentEnvironment, AmplitudeAgentTelemetry } from './AmplitudeAgentTelemetry.ts';
import { AirBridgeTracker } from './AirBridgeTracker.ts';
import { AmplitudeTracker } from './AmplitudeTracker.ts';
import type { IAgentTelemetry } from './AgentTelemetry.ts';
import { BRAZILIAN_PII_PATTERNS } from './brazilianPii.ts';
import { BrazeTracker } from './BrazeTracker.ts';
import { ConsoleTracker } from './ConsoleTracker.ts';
import { GovernedTracker, type AnalyticsObserver } from './GovernedTracker.ts';
import type { IAnalyticsDestination, IAnalyticsTracker } from './IAnalyticsTracker.ts';
import { ProductSessions } from './ProductSessions.ts';
import type { HttpPost } from './httpPost.ts';

export interface AnalyticsOptions {
  /** true (default) = no vendor sends anything. false = each vendor with a key sends for real. */
  dryRun?: boolean;
  /** true = debug mode for every vendor: verbose SDK logs and request/response lines. */
  debug?: boolean;
  amplitude: {
    /** Product events key (AMPLITUDE_API_KEY). Empty = product events are printed, not sent. */
    apiKey: string;
    /** Agent telemetry key (AMPLITUDE_AI_API_KEY). Optional: empty = agent events use apiKey, the same project. */
    aiApiKey?: string;
    serverZone: 'US' | 'EU';
  };
  /** Where the app runs, shown on agent events. Defaults to "local". */
  environment?: AgentEnvironment;
  braze: { apiKey: string; endpoint: string };
  airbridge: { apiToken: string; appName: string; packageName: string };
  /** Sends the vendor requests; tests replace it. Defaults to fetch. */
  post?: HttpPost;
  /** Where dry-run lines go; defaults to console.log. */
  log?: (line: string) => void;
  /** Sees each accepted and rejected product event (the live screen). Optional; errors never stop tracking. */
  observer?: AnalyticsObserver;
}

export interface AnalyticsWiring {
  /** Product events (pix_sent, page_viewed...), checked against the tracking plan and routed to each vendor. */
  tracker: IAnalyticsTracker;
  /** Agent turns (tool calls, model calls, fallbacks), votes and session ends. Amplitude only. */
  telemetry: IAgentTelemetry;
  /** Sends what is still queued in every vendor; call it before the process exits. */
  shutdown(): Promise<void>;
}

/** Builds the analytics wiring. Each vendor is dry run when its key is empty; live when it has one. */
export function createAnalyticsWiring({
  dryRun = true,
  debug = false,
  amplitude,
  braze,
  airbridge,
  post,
  log,
  observer,
  environment,
}: AnalyticsOptions): AnalyticsWiring {
  // Verbose SDK logs only in debug mode; the default stays silent.
  const logLevel = debug ? Types.LogLevel.Verbose : Types.LogLevel.None;

  // Live means: DRY_RUN is off AND the vendor has a key. Either one missing keeps that vendor in dry run.
  const live = !dryRun;

  // Product events: their own client and key. The log level is set in init(), which only runs when live.
  const amplitudeLive = live && amplitude.apiKey.length > 0;
  const amplitudeClient = createInstance();
  if (amplitudeLive) {
    amplitudeClient.init(amplitude.apiKey, { serverZone: amplitude.serverZone, logLevel });
  }

  // Agent telemetry: a second client. Its key is the AI key, or the product key when there is none.
  const aiKey = amplitude.aiApiKey || amplitude.apiKey;
  const aiLive = live && aiKey.length > 0;
  const aiClient = createInstance();
  if (aiLive) {
    aiClient.init(aiKey, { serverZone: amplitude.serverZone, logLevel });
  }
  const ai = new AmplitudeAI({
    amplitude: aiClient,
    config: new AIConfig({
      // full only when really sending. A dry run prints the events, so there the text is left out.
      contentMode: aiLive ? ContentMode.FULL : ContentMode.METADATA_ONLY,
      redactPii: true,
      customRedactionPatterns: BRAZILIAN_PII_PATTERNS,
      dryRun: !aiLive,
      debug,
    }),
  });

  // An empty key makes the tracker a dry run, so DRY_RUN=true hides the keys from it.
  const brazeTracker = new BrazeTracker({ ...braze, apiKey: live ? braze.apiKey : '', post, log, debug });
  const airbridgeTracker = new AirBridgeTracker({ ...airbridge, apiToken: live ? airbridge.apiToken : '', post, log, debug });
  // One set of product sessions per wiring: product events and agent events of an account share one session_id.
  const sessions = new ProductSessions();
  const amplitudeTracker: IAnalyticsDestination = amplitudeLive
    ? new AmplitudeTracker(amplitudeClient, sessions)
    : new ConsoleTracker(log, sessions);

  return {
    // Every event is checked against the tracking plan, then routed by DESTINATION_ROUTES (trackingPlan.ts).
    tracker: new GovernedTracker(
      { amplitude: amplitudeTracker, braze: brazeTracker, airbridge: airbridgeTracker },
      log,
      observer,
    ),
    // Not live: the SDK prints the agent events instead of sending them.
    // The provider and model of each turn come from the turn itself, so Claude and OpenAI are labelled correctly.
    telemetry: new AmplitudeAgentTelemetry(ai, environment, sessions),
    shutdown: async () => {
      await Promise.all([
        amplitudeClient.flush().promise,
        aiClient.flush().promise,
        brazeTracker.flush(),
        airbridgeTracker.flush(),
      ]);
    },
  };
}
