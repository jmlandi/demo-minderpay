/**
 * What it is: the product session of each signed-in account, kept in memory. A session id is the start time of the
 *   session in milliseconds since the Unix epoch, which is what Amplitude expects in `session_id`.
 * Why it exists: without a session_id, Amplitude files every event under "no session". One shared place means the
 *   product events and the agent events of an account carry the same id and land in the same Amplitude session.
 * Used by: AmplitudeTracker, ConsoleTracker (dry run) and AmplitudeAgentTelemetry, all from analyticsWiring.ts.
 */

/** 30 minutes idle ends a session. This is Amplitude's own default, so the server and the Amplitude UI agree. */
export const SESSION_TIMEOUT_MS = 30 * 60_000;

/** Above this many accounts in memory, accounts idle for longer than the timeout are forgotten before a new one is added. */
const MAX_TRACKED_USERS = 1000;

interface Session {
  id: number;
  lastActivity: number;
}

/** The current session id of each user, with the idle timeout applied. */
export class ProductSessions {
  private readonly sessions = new Map<string, Session>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly timeoutMs: number = SESSION_TIMEOUT_MS,
  ) {}

  /** The accounts currently remembered. */
  get size(): number {
    return this.sessions.size;
  }

  /** The current session id; a new session starts when there is none or the user was idle for more than the timeout. */
  touch(userId: string): number {
    const now = this.now();
    const current = this.sessions.get(userId);
    if (current && now - current.lastActivity <= this.timeoutMs) {
      current.lastActivity = now;
      return current.id;
    }
    return this.open(userId, now, now);
  }

  /** Always starts a new session (sign-in). Two starts in the same millisecond still get different ids. */
  start(userId: string): number {
    const now = this.now();
    const previous = this.sessions.get(userId);
    return this.open(userId, previous && previous.id >= now ? previous.id + 1 : now, now);
  }

  /** Forgets the session (sign-out): the next event of this user starts a new one. */
  end(userId: string): void {
    this.sessions.delete(userId);
  }

  private open(userId: string, id: number, now: number): number {
    if (this.sessions.size > MAX_TRACKED_USERS) this.pruneIdle(now);
    this.sessions.set(userId, { id, lastActivity: now });
    return id;
  }

  private pruneIdle(now: number): void {
    for (const [userId, session] of this.sessions) {
      if (now - session.lastActivity > this.timeoutMs) this.sessions.delete(userId);
    }
  }
}
