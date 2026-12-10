/**
 * What it is: counts the open live streams: per user and in total.
 * Why it exists: an open stream holds a connection and a timer. A few per user and a cap for the server keep a
 *   runaway tab (or a crowd) from using them all. Counts only: nothing about the user is kept.
 * Used by: adminRoutes.tsx (the stream route).
 */

/** Default: 3 open streams per user and 50 in total. */
export const MAX_STREAMS_PER_USER = 3;
export const MAX_STREAMS_TOTAL = 50;

export class StreamLimiter {
  private readonly perKey = new Map<string, number>();
  private total = 0;

  constructor(
    private readonly perUser = MAX_STREAMS_PER_USER,
    private readonly maxTotal = MAX_STREAMS_TOTAL,
  ) {}

  /** Reserves a slot for this user. False when the user or the server is at its cap. */
  tryOpen(key: string): boolean {
    const open = this.perKey.get(key) ?? 0;
    if (open >= this.perUser || this.total >= this.maxTotal) return false;
    this.perKey.set(key, open + 1);
    this.total += 1;
    return true;
  }

  /** Frees the slot of a stream that has ended. Closing an unknown key does nothing. */
  close(key: string): void {
    const open = this.perKey.get(key) ?? 0;
    if (open === 0) return;
    if (open === 1) this.perKey.delete(key);
    else this.perKey.set(key, open - 1);
    this.total -= 1;
  }
}
