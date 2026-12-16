/**
 * What it is: tests of ProductSessions, the in-memory product session of each signed-in account.
 * Why it exists: Amplitude files events with no session_id under "no session". These rules decide which id an event
 *   gets, so they are checked with a fake clock: the same id inside 30 minutes, a new one after, and no leaks.
 */
import { describe, expect, it } from 'vitest';
import { ProductSessions, SESSION_TIMEOUT_MS } from '../../../src/analytics/ProductSessions.ts';

const MINUTE = 60_000;
const START = 1_800_000_000_000;

function clock(): { now: () => number; advance: (ms: number) => void } {
  let time = START;
  return { now: () => time, advance: (ms) => void (time += ms) };
}

describe('ProductSessions', () => {
  it('uses 30 minutes, like Amplitude', () => {
    expect(SESSION_TIMEOUT_MS).toBe(30 * MINUTE);
  });

  it('the same id within 30 min', () => {
    const time = clock();
    const sessions = new ProductSessions(time.now);
    const first = sessions.touch('a');
    time.advance(10 * MINUTE);

    expect(first).toBe(START);
    expect(sessions.touch('a')).toBe(first);
  });

  it('a touch extends the window (3 touches 20 min apart = one session)', () => {
    const time = clock();
    const sessions = new ProductSessions(time.now);
    const first = sessions.touch('a');
    time.advance(20 * MINUTE);
    const second = sessions.touch('a');
    time.advance(20 * MINUTE);
    const third = sessions.touch('a');

    expect([second, third]).toEqual([first, first]);
  });

  it('a new id after more than 30 min idle', () => {
    const time = clock();
    const sessions = new ProductSessions(time.now);
    const first = sessions.touch('a');
    time.advance(30 * MINUTE + 1);

    expect(sessions.touch('a')).toBe(START + 30 * MINUTE + 1);
    expect(sessions.touch('a')).not.toBe(first);
  });

  it('exactly 30 min is still the same session', () => {
    const time = clock();
    const sessions = new ProductSessions(time.now);
    const first = sessions.touch('a');
    time.advance(30 * MINUTE);

    expect(sessions.touch('a')).toBe(first);
  });

  it('`start` forces a new id inside the window', () => {
    const time = clock();
    const sessions = new ProductSessions(time.now);
    const first = sessions.touch('a');
    time.advance(5 * MINUTE);
    const started = sessions.start('a');

    expect(started).toBe(START + 5 * MINUTE);
    expect(started).not.toBe(first);
    expect(sessions.touch('a')).toBe(started);
  });

  it('`start` at the same ms gives a different id', () => {
    const sessions = new ProductSessions(() => START);
    const first = sessions.start('a');
    const second = sessions.start('a');

    expect(first).toBe(START);
    expect(second).toBe(START + 1);
    expect(sessions.touch('a')).toBe(second);
  });

  it('`end` → the next touch is a new session', () => {
    const time = clock();
    const sessions = new ProductSessions(time.now);
    const first = sessions.touch('a');
    time.advance(MINUTE);
    sessions.end('a');

    expect(sessions.touch('a')).toBe(START + MINUTE);
    expect(sessions.touch('a')).not.toBe(first);
  });

  it('`end` of an unknown user does nothing', () => {
    expect(() => new ProductSessions().end('nobody')).not.toThrow();
  });

  it('users are independent', () => {
    const time = clock();
    const sessions = new ProductSessions(time.now);
    const a = sessions.touch('a');
    time.advance(MINUTE);
    const b = sessions.touch('b');
    sessions.end('a');

    expect(b).toBe(START + MINUTE);
    expect(sessions.touch('b')).toBe(b);
    expect(a).not.toBe(b);
  });

  it('the cap prunes idle entries and keeps active ones', () => {
    const time = clock();
    const sessions = new ProductSessions(time.now);
    for (let i = 0; i < 1000; i += 1) sessions.touch(`idle-${i}`);
    time.advance(31 * MINUTE);
    const active = sessions.touch('active');
    time.advance(MINUTE);
    sessions.touch('newcomer');

    expect(sessions.size).toBe(2);
    expect(sessions.touch('active')).toBe(active);
  });

  it('the cap keeps entries that are not idle, even above the limit', () => {
    const sessions = new ProductSessions(() => START);
    for (let i = 0; i < 1005; i += 1) sessions.touch(`user-${i}`);

    expect(sessions.size).toBe(1005);
  });
});
