/**
 * What it is: the in-memory store of signed-in sessions and of sign-ins that are in progress.
 * Why it exists: the browser holds only a random id; the email stays on the server. Everything lives in memory,
 *   so a restart signs everyone out (decision 152). That is acceptable for a demo and keeps personal data off disk.
 * Used by: gatedApp.ts (reads sessions), authRoutes.tsx (creates and checks sign-ins).
 */
import { randomBytes } from 'node:crypto';
import { createCodeVerifier } from './pkce.ts';

/** A session lasts this long from sign-in (absolute, not renewed). */
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
/** A sign-in that has not finished within this time is refused. */
const PENDING_TTL_MS = 10 * 60 * 1000;
/** Most sessions kept at once. When full, the oldest one is dropped. */
const DEFAULT_MAX_SESSIONS = 500;
/** Most sign-ins in progress at once. Caps memory when anonymous visitors call /auth/start in a loop. */
export const DEFAULT_MAX_PENDING = 1000;

export interface SessionStoreOptions {
  /** Clock in milliseconds since epoch. Tests pass a fake one. */
  now?: () => number;
  /** Most sessions kept at once. Defaults to 500. */
  maxSessions?: number;
  /** Most pending sign-ins kept at once. Defaults to 1000. */
  maxPending?: number;
}

/** What a sign-in needs when it comes back from Google: the nonce and the PKCE verifier. */
export interface PendingSignIn {
  state: string;
  nonce: string;
  verifier: string;
}

interface SessionEntry {
  email: string;
  expiresAt: number;
}

interface PendingEntry {
  nonce: string;
  verifier: string;
  expiresAt: number;
}

/** Keeps the sessions and the pending sign-ins in memory. */
export class SessionStore {
  private readonly sessions = new Map<string, SessionEntry>();
  private readonly pending = new Map<string, PendingEntry>();
  private readonly now: () => number;
  private readonly maxSessions: number;
  private readonly maxPending: number;

  constructor(options: SessionStoreOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.maxSessions = options.maxSessions ?? DEFAULT_MAX_SESSIONS;
    this.maxPending = options.maxPending ?? DEFAULT_MAX_PENDING;
  }

  /** Starts a session for an email and returns its id (32 random bytes, base64url). */
  create(email: string): string {
    this.pruneExpired();
    while (this.sessions.size >= this.maxSessions) {
      const oldest = this.sessions.keys().next().value;
      if (oldest === undefined) break;
      this.sessions.delete(oldest);
    }
    const id = randomBytes(32).toString('base64url');
    this.sessions.set(id, { email, expiresAt: this.now() + SESSION_TTL_MS });
    return id;
  }

  /** The session's email, or null if the id is unknown or the session has ended. */
  get(id: string): { email: string } | null {
    const entry = this.sessions.get(id);
    if (!entry) return null;
    if (this.now() >= entry.expiresAt) {
      this.sessions.delete(id);
      return null;
    }
    return { email: entry.email };
  }

  /** Ends a session ("Sign out"). Unknown ids are ignored. */
  destroy(id: string): void {
    this.sessions.delete(id);
  }

  /** Starts a sign-in: a new state, nonce and PKCE verifier, kept for 10 minutes. */
  createPending(): PendingSignIn {
    this.prunePending();
    while (this.pending.size >= this.maxPending) {
      const oldest = this.pending.keys().next().value;
      if (oldest === undefined) break;
      this.pending.delete(oldest);
    }
    const state = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const verifier = createCodeVerifier();
    this.pending.set(state, { nonce, verifier, expiresAt: this.now() + PENDING_TTL_MS });
    return { state, nonce, verifier };
  }

  /** Takes a sign-in by its state. Works once: a second call (or an expired state) returns null. */
  takePending(state: string): { nonce: string; verifier: string } | null {
    const entry = this.pending.get(state);
    if (!entry) return null;
    this.pending.delete(state);
    if (this.now() >= entry.expiresAt) return null;
    return { nonce: entry.nonce, verifier: entry.verifier };
  }

  private pruneExpired(): void {
    const now = this.now();
    for (const [id, entry] of this.sessions) {
      if (now >= entry.expiresAt) this.sessions.delete(id);
    }
  }

  private prunePending(): void {
    const now = this.now();
    for (const [state, entry] of this.pending) {
      if (now >= entry.expiresAt) this.pending.delete(state);
    }
  }
}
