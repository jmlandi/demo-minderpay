/**
 * What it is: the daily cap on AI calls for one workspace; the count restarts at São Paulo midnight.
 */

const QUOTA_TIME_ZONE = 'America/Sao_Paulo';

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: QUOTA_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Thrown when a workspace has used all its AI calls for the day. */
export class QuotaExceededError extends Error {
  constructor(readonly limit: number) {
    super('Daily AI quota exceeded');
    this.name = 'QuotaExceededError';
  }
}

/** Counts AI calls per São Paulo day and refuses the ones over the limit. */
export class DailyQuota {
  private day = '';
  private used = 0;

  constructor(
    private readonly limit: number,
    private readonly now: () => Date = () => new Date(),
  ) {
    if (!Number.isInteger(limit) || limit <= 0) {
      throw new RangeError('DailyQuota limit must be a positive integer');
    }
  }

  /** Reserves one call for today; throws QuotaExceededError when the day's limit is used up. */
  take(): void {
    const today = dayFormatter.format(this.now());
    if (today !== this.day) {
      this.day = today;
      this.used = 0;
    }
    if (this.used >= this.limit) {
      throw new QuotaExceededError(this.limit);
    }
    this.used += 1;
  }

  /** Calls used today and the daily limit. */
  usage(): { used: number; limit: number } {
    const today = dayFormatter.format(this.now());
    const used = today === this.day ? this.used : 0;
    return { used, limit: this.limit };
  }
}
