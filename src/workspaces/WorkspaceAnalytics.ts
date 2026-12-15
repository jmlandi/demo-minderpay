/**
 * What it is: one workspace's analytics. A stable tracker and telemetry object whose wiring can be swapped when the
 *   user saves new vendor keys, plus the status and masked view of those keys.
 * Why it exists: each user pastes their own keys in the admin panel. The keys live only in memory, and "send for real"
 *   is off until the user turns it on. The rest of the app keeps the same objects, so nothing else has to change.
 *   It also owns the workspace's live feed, which the "Ao vivo" admin screen reads.
 * Used by: AnalyticsHub.ts (one per workspace), workspaceApp.ts (the container gets the stable objects),
 *   admin (saves, shows and clears the keys; reads the live feed).
 */
import {
  createAnalyticsWiring,
  type AnalyticsWiring,
} from '../analytics/analyticsWiring.ts';
import type { AgentTurn, IAgentTelemetry } from '../analytics/AgentTelemetry.ts';
import type { AgentEnvironment } from '../analytics/AmplitudeAgentTelemetry.ts';
import type { AnalyticsProperties, IAnalyticsTracker } from '../analytics/IAnalyticsTracker.ts';
import type { HttpPost } from '../analytics/httpPost.ts';
import { LiveFeed, type LiveDestination, type LiveMode } from '../live/LiveFeed.ts';

/** The vendor settings one user has pasted. Secrets stay in memory only. */
export interface VendorKeys {
  amplitudeApiKey: string;
  /** Optional: when empty, agent events use amplitudeApiKey. */
  amplitudeAiApiKey: string;
  amplitudeServerZone: 'US' | 'EU';
  brazeApiKey: string;
  brazeEndpoint: string;
  airbridgeApiToken: string;
  airbridgeAppName: string;
  airbridgePackageName: string;
  /** false (default) = simulation: the requests are built, nothing is sent. */
  sendForReal: boolean;
}

/** Braze's default REST endpoint (the same default as BRAZE_REST_ENDPOINT). */
export const DEFAULT_BRAZE_ENDPOINT = 'https://rest.iad-01.braze.com';
/** AirBridge package of the demo app (the same default as AIRBRIDGE_PACKAGE_NAME). */
export const DEFAULT_AIRBRIDGE_PACKAGE = 'com.minders.pay.demo';

/** No keys, simulation only. */
export const NO_VENDOR_KEYS: VendorKeys = {
  amplitudeApiKey: '',
  amplitudeAiApiKey: '',
  amplitudeServerZone: 'US',
  brazeApiKey: '',
  brazeEndpoint: DEFAULT_BRAZE_ENDPOINT,
  airbridgeApiToken: '',
  airbridgeAppName: '',
  airbridgePackageName: DEFAULT_AIRBRIDGE_PACKAGE,
  sendForReal: false,
};

/** What the screen shows for a vendor: no key, simulation, or sending for real. */
export type VendorStatus = 'no_key' | 'dry_run' | 'active';

/** Status of each vendor for the admin screen. */
export interface VendorStatuses {
  amplitude: VendorStatus;
  braze: VendorStatus;
  airbridge: VendorStatus;
}

/** Secret fields as the screen may show them. */
export interface MaskedKeys {
  amplitudeApiKey: string;
  amplitudeAiApiKey: string;
  brazeApiKey: string;
  airbridgeApiToken: string;
}

const MASK = '••••';
const MIN_LENGTH_TO_SHOW_TAIL = 8;
const TAIL_LENGTH = 4;

/** Shows only the last 4 characters of a long secret; a short one is hidden completely; empty stays empty. */
export function maskSecret(value: string): string {
  if (value === '') return '';
  if (value.length < MIN_LENGTH_TO_SHOW_TAIL) return MASK;
  return `${MASK}${value.slice(-TAIL_LENGTH)}`;
}

/** Status of one vendor: no key at all, a key in simulation, or a key that sends for real. */
function statusOf(hasKey: boolean, sendForReal: boolean): VendorStatus {
  if (!hasKey) return 'no_key';
  return sendForReal ? 'active' : 'dry_run';
}

export interface WorkspaceAnalyticsOptions {
  /** Where the app runs, shown on agent events. Defaults to "local". */
  environment?: AgentEnvironment;
  /** Sends the vendor requests; tests pass a fake. Defaults to fetch. */
  post?: HttpPost;
  /** Where dry-run lines go. Default: nowhere, so workspace events never reach the server console. */
  log?: (line: string) => void;
}

const NONE = '-';

/** Keeps only the values the live feed can show: text, numbers and booleans. */
function scalarsOf(properties: AnalyticsProperties): Record<string, string | number | boolean> {
  const kept: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') kept[key] = value;
  }
  return kept;
}

/** The only fields an agent turn shows on the live screen: ids, counts, model and tool names, the fallback type. No text. */
function aiTurnProperties(turn: AgentTurn): Record<string, string | number | boolean> {
  const calls = turn.recorder.modelCalls;
  const tools = [...new Set(turn.recorder.toolCalls.map((call) => call.name))];
  return {
    accountId: turn.accountId,
    source: turn.source,
    provider: turn.recorder.attempt?.provider ?? NONE,
    model: turn.recorder.attempt?.model ?? NONE,
    modelCalls: calls.length,
    inputTokens: calls.reduce((sum, call) => sum + call.inputTokens, 0),
    outputTokens: calls.reduce((sum, call) => sum + call.outputTokens, 0),
    tools: tools.length > 0 ? tools.join(',') : NONE,
    fallback: turn.fallbackErrorType ?? NONE,
    latencyMs: turn.latencyMs,
  };
}

/** One workspace's analytics: a stable tracker and telemetry whose wiring is replaced when the keys change. */
export class WorkspaceAnalytics {
  readonly tracker: IAnalyticsTracker;
  readonly telemetry: IAgentTelemetry;
  /** The events and agent turns this workspace produced, newest last. Cleared with the keys. */
  readonly feed = new LiveFeed();
  private wiring: AnalyticsWiring;
  private vendorKeys: VendorKeys = NO_VENDOR_KEYS;

  constructor(private readonly options: WorkspaceAnalyticsOptions = {}) {
    this.wiring = this.build(NO_VENDOR_KEYS);
    // The container keeps these two objects; the wiring behind them changes with the keys.
    this.tracker = { track: (event, properties) => this.wiring.tracker.track(event, properties) };
    this.telemetry = {
      recordTurn: (turn) => this.recordTurn(turn),
      recordFeedback: (feedback) => this.wiring.telemetry.recordFeedback(feedback),
      endSession: (...session) => this.wiring.telemetry.endSession(...session),
    };
  }

  /** Replaces the wiring with one built from these keys, then flushes the old one (its errors are ignored). */
  configure(keys: VendorKeys): void {
    const previous = this.wiring;
    this.vendorKeys = keys;
    this.wiring = this.build(keys);
    previous.shutdown().catch(() => undefined);
  }

  /** Back to no keys and simulation, and empties the live feed. */
  clear(): void {
    this.configure(NO_VENDOR_KEYS);
    this.feed.clear();
  }

  /** The keys in use now (secrets included: the caller must not show them). */
  keys(): VendorKeys {
    return this.vendorKeys;
  }

  /** Status of each vendor. */
  status(): VendorStatuses {
    const keys = this.vendorKeys;
    return {
      amplitude: statusOf(keys.amplitudeApiKey !== '' || keys.amplitudeAiApiKey !== '', keys.sendForReal),
      braze: statusOf(keys.brazeApiKey !== '', keys.sendForReal),
      airbridge: statusOf(keys.airbridgeApiToken !== '', keys.sendForReal),
    };
  }

  /** The secret fields, masked for the screen. */
  maskedKeys(): MaskedKeys {
    const keys = this.vendorKeys;
    return {
      amplitudeApiKey: maskSecret(keys.amplitudeApiKey),
      amplitudeAiApiKey: maskSecret(keys.amplitudeAiApiKey),
      brazeApiKey: maskSecret(keys.brazeApiKey),
      airbridgeApiToken: maskSecret(keys.airbridgeApiToken),
    };
  }

  /** Flushes what is queued in the current wiring. */
  shutdown(): Promise<void> {
    return this.wiring.shutdown();
  }

  /** Simulation or sent for real, as the admin screen shows it: "sent" only with the key and send-for-real on. */
  private modeOf(destination: LiveDestination): LiveMode {
    if (destination === 'amplitude_ai') {
      // Agent events use the AI key, or the product key when there is none (analyticsWiring.ts).
      const key = this.vendorKeys.amplitudeAiApiKey || this.vendorKeys.amplitudeApiKey;
      return key !== '' && this.vendorKeys.sendForReal ? 'sent' : 'dry_run';
    }
    if (destination === 'amplitude') {
      // Product events go to the product key only: the AI key alone sends nothing of them.
      return this.vendorKeys.amplitudeApiKey !== '' && this.vendorKeys.sendForReal ? 'sent' : 'dry_run';
    }
    return this.status()[destination] === 'active' ? 'sent' : 'dry_run';
  }

  /** Passes the turn to the wiring, then shows it in the live feed. */
  private recordTurn(turn: AgentTurn): void {
    this.wiring.telemetry.recordTurn(turn);
    this.feed.record({
      kind: 'ai_turn',
      name: turn.agentName,
      destinations: [{ name: 'amplitude_ai', mode: this.modeOf('amplitude_ai') }],
      properties: aiTurnProperties(turn),
    });
  }

  private build(keys: VendorKeys): AnalyticsWiring {
    return createAnalyticsWiring({
      observer: {
        accepted: (event, properties, destinations) => {
          this.feed.record({
            kind: 'event',
            name: event,
            destinations: destinations.map((name) => ({ name, mode: this.modeOf(name) })),
            properties: scalarsOf(properties),
          });
        },
        rejected: (event, fields) => {
          this.feed.record({ kind: 'rejected', name: event, destinations: [], properties: { campos: fields.join(',') } });
        },
      },
      dryRun: !keys.sendForReal,
      amplitude: {
        apiKey: keys.amplitudeApiKey,
        aiApiKey: keys.amplitudeAiApiKey,
        serverZone: keys.amplitudeServerZone,
      },
      braze: { apiKey: keys.brazeApiKey, endpoint: keys.brazeEndpoint },
      airbridge: {
        apiToken: keys.airbridgeApiToken,
        appName: keys.airbridgeAppName,
        packageName: keys.airbridgePackageName,
      },
      environment: this.options.environment,
      post: this.options.post,
      log: this.options.log ?? (() => undefined),
    });
  }
}
