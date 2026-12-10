/**
 * What it is: the analytics of every open workspace, one per workspace key.
 * Why it exists: the vendor keys belong to a signed-in session. Dropping a workspace (logout, delete, sweep) forgets them.
 * Used by: workspaceApp.ts (one per workspace), gatedApp.ts (logout), WorkspaceRegistry callers (delete and sweep via onDelete),
 *   server.ts (shutdown).
 */
import { WorkspaceAnalytics } from './WorkspaceAnalytics.ts';

/** Keeps one WorkspaceAnalytics per workspace key, in memory. */
export class AnalyticsHub {
  private readonly byKey = new Map<string, WorkspaceAnalytics>();

  constructor(private readonly create: () => WorkspaceAnalytics = () => new WorkspaceAnalytics()) {}

  /** The analytics of a workspace, created on first use. */
  for(key: string): WorkspaceAnalytics {
    const existing = this.byKey.get(key);
    if (existing) return existing;
    const created = this.create();
    this.byKey.set(key, created);
    return created;
  }

  /** Forgets a workspace's keys (clears them) and removes it from the hub. Unknown keys are ignored. */
  drop(key: string): void {
    const analytics = this.byKey.get(key);
    if (!analytics) return;
    analytics.clear();
    this.byKey.delete(key);
  }

  /** Flushes every workspace before the process stops. A failing vendor does not stop the others. */
  async shutdownAll(): Promise<void> {
    await Promise.all([...this.byKey.values()].map((analytics) => analytics.shutdown().catch(() => undefined)));
  }
}
