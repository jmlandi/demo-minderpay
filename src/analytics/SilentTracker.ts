/**
 * What it is: an analytics tracker that drops every event without printing or sending it.
 * Why it exists: workspace databases are seeded and used in the background; their events must not reach the console or any vendor.
 * Used by: src/workspaces/workspaceApp.ts.
 */
import type { IAnalyticsTracker } from './IAnalyticsTracker.ts';

/** Drops every event. */
export class SilentTracker implements IAnalyticsTracker {
  track(): void {}
}
