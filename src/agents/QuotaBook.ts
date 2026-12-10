/**
 * What it is: one daily AI allowance per workspace key, kept for the life of the process.
 * Why it exists: a reset or a delete of a workspace must not give its owner a new allowance for the day.
 *   A restart does reset it, which is accepted.
 * Used by: workspaceApp.ts (each workspace takes its allowance from here), server.ts (builds the book).
 */
import { DailyQuota } from './DailyQuota.ts';

/** Hands out the DailyQuota of each workspace key, creating it on first use. */
export class QuotaBook {
  private readonly quotas = new Map<string, DailyQuota>();

  constructor(
    private readonly limit: number,
    private readonly now?: () => Date,
  ) {}

  /** The allowance of one workspace. The same key always gets the same object. */
  for(key: string): DailyQuota {
    const existing = this.quotas.get(key);
    if (existing) return existing;
    const quota = new DailyQuota(this.limit, this.now);
    this.quotas.set(key, quota);
    return quota;
  }
}
