/**
 * What it is: tests of the in-memory sign-in store (sessions and pending sign-ins).
 * Why it exists: a session must end after 12 hours, the number of sessions is capped, and a sign-in state can be used once.
 * Used by: `npm test`. Uses a fake clock.
 */
import { describe, expect, it } from 'vitest';
import { SessionStore } from '../../../src/auth/SessionStore.ts';

const HOUR_MS = 60 * 60 * 1000;

/** A store with a clock the test moves by hand. */
function storeAt(startMs = 1_800_000_000_000, maxSessions?: number, maxPending?: number) {
  let nowMs = startMs;
  const store = new SessionStore({ now: () => nowMs, maxSessions, maxPending });
  return { store, advance: (ms: number) => (nowMs += ms) };
}

describe('SessionStore: sessions', () => {
  it('creates a session id of 32 random bytes and returns the email it was made for', () => {
    const { store } = storeAt();
    const id = store.create('maria@minders.io');
    expect(Buffer.from(id, 'base64url')).toHaveLength(32);
    expect(store.get(id)).toEqual({ email: 'maria@minders.io' });
  });

  it('returns null for an unknown id', () => {
    expect(storeAt().store.get('nope')).toBeNull();
  });

  it('ends a session after 12 hours', () => {
    const { store, advance } = storeAt();
    const id = store.create('maria@minders.io');
    advance(12 * HOUR_MS - 1);
    expect(store.get(id)).not.toBeNull();
    advance(1);
    expect(store.get(id)).toBeNull();
  });

  it('destroys a session', () => {
    const { store } = storeAt();
    const id = store.create('maria@minders.io');
    store.destroy(id);
    expect(store.get(id)).toBeNull();
  });

  it('keeps at most 500 sessions and drops the oldest when full', () => {
    const { store } = storeAt();
    const ids: string[] = [];
    for (let index = 0; index < 501; index++) {
      ids.push(store.create(`user${index}@minders.io`));
    }
    expect(store.get(ids[0] ?? '')).toBeNull();
    expect(store.get(ids[1] ?? '')).toEqual({ email: 'user1@minders.io' });
    expect(store.get(ids[500] ?? '')).toEqual({ email: 'user500@minders.io' });
  });

  it('removes expired sessions when a new one is created', () => {
    const { store, advance } = storeAt(undefined, 2);
    const old = store.create('old@minders.io');
    advance(13 * HOUR_MS);
    store.create('new@minders.io');
    store.create('other@minders.io');
    // The old session was expired and pruned, so the cap of 2 keeps the two new ones.
    expect(store.get(old)).toBeNull();
  });
});

describe('SessionStore: pending sign-ins', () => {
  it('creates a state, a nonce and a verifier', () => {
    const { store } = storeAt();
    const pending = store.createPending();
    expect(pending.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pending.nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pending.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('gives the nonce and verifier back once, for the state', () => {
    const { store } = storeAt();
    const pending = store.createPending();
    expect(store.takePending(pending.state)).toEqual({ nonce: pending.nonce, verifier: pending.verifier });
    expect(store.takePending(pending.state)).toBeNull();
  });

  it('returns null for an unknown state', () => {
    expect(storeAt().store.takePending('unknown-state')).toBeNull();
  });

  it('keeps a pending sign-in for 10 minutes', () => {
    const { store, advance } = storeAt();
    const pending = store.createPending();
    advance(10 * 60 * 1000 - 1);
    expect(store.takePending(pending.state)).not.toBeNull();
  });

  it('keeps at most maxPending sign-ins and drops the oldest when full', () => {
    const { store } = storeAt(undefined, undefined, 3);
    const first = store.createPending();
    store.createPending();
    store.createPending();
    const fourth = store.createPending();
    expect(store.takePending(first.state)).toBeNull();
    expect(store.takePending(fourth.state)).toEqual({ nonce: fourth.nonce, verifier: fourth.verifier });
  });

  it('expires a pending sign-in at 10 minutes', () => {
    const { store, advance } = storeAt();
    const pending = store.createPending();
    advance(10 * 60 * 1000);
    expect(store.takePending(pending.state)).toBeNull();
  });
});
