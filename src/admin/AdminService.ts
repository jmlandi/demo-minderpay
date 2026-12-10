/**
 * What it is: the admin actions for one signed-in user: the status of their analytics, their keys, and their workspace
 *   (reset, delete) plus the cleanup of idle workspaces.
 * Why it exists: the routes stay thin and the rules sit in one place; the logs name the action only, never the email or a key.
 * Used by: admin/adminRoutes.tsx.
 */
import type { KeysForm } from './keySchemas.ts';
import type { LiveFeed } from '../live/LiveFeed.ts';
import type { AnalyticsHub } from '../workspaces/AnalyticsHub.ts';
import type { MaskedKeys, VendorStatuses } from '../workspaces/WorkspaceAnalytics.ts';
import type { WorkspaceRegistry } from '../workspaces/WorkspaceRegistry.ts';
import { sweepWorkspaces } from '../workspaces/WorkspaceSweeper.ts';

export interface AdminServiceOptions {
  registry: Pick<WorkspaceRegistry, 'keyFor' | 'reset' | 'delete' | 'list' | 'deleteByKey'>;
  hub: Pick<AnalyticsHub, 'for' | 'drop'>;
  /** Clock in milliseconds (tests pass a fake one). */
  now?: () => number;
  /** Log line sink. Only fixed phrases go here. */
  log?: (line: string) => void;
}

/** What the "Visão geral" tab shows. */
export interface AdminOverview {
  status: VendorStatuses;
  sendForReal: boolean;
  /** Last use of the workspace file, or null when the workspace does not exist yet. */
  lastUsedMs: number | null;
  /** How many entries the live feed holds now. */
  recentEvents: number;
}

/** What the "Chaves" tab shows: secrets only as masks, the other settings as they are. */
export interface AdminKeysView {
  status: VendorStatuses;
  sendForReal: boolean;
  masked: MaskedKeys;
  amplitudeServerZone: 'US' | 'EU';
  brazeEndpoint: string;
  airbridgeAppName: string;
  airbridgePackageName: string;
}

/** The admin actions. Each one acts on the workspace of the email it is given. */
export class AdminService {
  private readonly now: () => number;
  private readonly log: (line: string) => void;

  constructor(private readonly options: AdminServiceOptions) {
    this.now = options.now ?? (() => Date.now());
    this.log = options.log ?? ((line) => console.log(line));
  }

  /** Status and the last use of the workspace of an email. */
  overview(email: string): AdminOverview {
    const key = this.options.registry.keyFor(email);
    const analytics = this.options.hub.for(key);
    return {
      status: analytics.status(),
      sendForReal: analytics.keys().sendForReal,
      lastUsedMs: this.options.registry.list().find((info) => info.key === key)?.lastUsedMs ?? null,
      recentEvents: analytics.feed.size(),
    };
  }

  /** The live feed of the workspace of an email: what the "Ao vivo" screen shows. */
  feed(email: string): LiveFeed {
    return this.options.hub.for(this.options.registry.keyFor(email)).feed;
  }

  /** The keys view: masks for the secrets, the plain settings as they are. */
  keys(email: string): AdminKeysView {
    const analytics = this.options.hub.for(this.options.registry.keyFor(email));
    const current = analytics.keys();
    return {
      status: analytics.status(),
      sendForReal: current.sendForReal,
      masked: analytics.maskedKeys(),
      amplitudeServerZone: current.amplitudeServerZone,
      brazeEndpoint: current.brazeEndpoint,
      airbridgeAppName: current.airbridgeAppName,
      airbridgePackageName: current.airbridgePackageName,
    };
  }

  /** Saves the keys: an empty field keeps its current value. Keys stay in memory only. */
  saveKeys(email: string, form: KeysForm, sendForReal: boolean): void {
    const analytics = this.options.hub.for(this.options.registry.keyFor(email));
    const current = analytics.keys();
    const pick = (value: string, fallback: string) => (value === '' ? fallback : value);
    analytics.configure({
      amplitudeApiKey: pick(form.amplitudeApiKey, current.amplitudeApiKey),
      amplitudeAiApiKey: pick(form.amplitudeAiApiKey, current.amplitudeAiApiKey),
      amplitudeServerZone: form.amplitudeServerZone === '' ? current.amplitudeServerZone : form.amplitudeServerZone,
      brazeApiKey: pick(form.brazeApiKey, current.brazeApiKey),
      brazeEndpoint: pick(form.brazeEndpoint, current.brazeEndpoint),
      airbridgeApiToken: pick(form.airbridgeApiToken, current.airbridgeApiToken),
      airbridgeAppName: pick(form.airbridgeAppName, current.airbridgeAppName),
      airbridgePackageName: pick(form.airbridgePackageName, current.airbridgePackageName),
      sendForReal,
    });
    this.log('[admin] keys saved');
  }

  /** Drops every key of the user (memory only, nothing on disk). */
  clearKeys(email: string): void {
    this.options.hub.drop(this.options.registry.keyFor(email));
    this.log('[admin] keys cleared');
  }

  /** Deletes the user's demo database and creates it again with the demo data. Keys are kept. */
  resetDatabase(email: string): void {
    this.options.registry.reset(email);
    this.log('[admin] db reset');
  }

  /** Deletes the user's database for good (keys are dropped with it). The next visit creates a fresh demo. */
  deleteDatabase(email: string): void {
    this.options.registry.delete(email);
    this.log('[admin] db deleted');
  }

  /** Removes the idle workspaces now (the same rule as the hourly sweep). Returns how many were removed. */
  cleanParked(): number {
    const { removed } = sweepWorkspaces(this.options.registry, this.now());
    this.log(`[admin] parked cleaned: ${removed}`);
    return removed;
  }
}
