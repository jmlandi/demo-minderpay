/**
 * What it is: tests of the live feed: a ring buffer of the last events of one workspace, in memory only.
 * Why it exists: the "Ao vivo" screen reads it; the ids let a reconnecting stream skip what it already showed.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { LiveFeed } from '../../../src/live/LiveFeed.ts';

const BASE = { kind: 'event' as const, name: 'pix_sent', destinations: [], properties: {} };

function fill(feed: LiveFeed, count: number): void {
  for (let i = 1; i <= count; i++) feed.record({ ...BASE, name: `event_${i}` });
}

describe('LiveFeed', () => {
  it('gives each entry the next id, starting at 1', () => {
    const feed = new LiveFeed();
    expect(feed.record(BASE).id).toBe(1);
    expect(feed.record(BASE).id).toBe(2);
  });

  it('stamps each entry with the time from the clock', () => {
    const feed = new LiveFeed(200, () => new Date('2026-12-10T12:00:00.000Z'));
    expect(feed.record(BASE).at).toBe('2026-12-10T12:00:00.000Z');
  });

  it('the 201st entry drops the oldest', () => {
    const feed = new LiveFeed();
    fill(feed, 201);
    expect(feed.size()).toBe(200);
    expect(feed.recent(0, 500)[0]?.name).toBe('event_2');
  });

  it('recent is oldest first, skips ids up to afterId, and keeps only the newest limit', () => {
    const feed = new LiveFeed();
    fill(feed, 5);
    expect(feed.recent(2, 50).map((e) => e.id)).toEqual([3, 4, 5]);
    expect(feed.recent(0, 2).map((e) => e.id)).toEqual([4, 5]);
  });

  it('unsubscribe stops the calls', () => {
    const feed = new LiveFeed();
    const seen: number[] = [];
    const stop = feed.subscribe((e) => seen.push(e.id));
    feed.record(BASE);
    stop();
    feed.record(BASE);
    expect(seen).toEqual([1]);
  });

  it('a throwing listener does not stop the others', () => {
    const feed = new LiveFeed();
    const seen: number[] = [];
    feed.subscribe(() => {
      throw new Error('broken screen');
    });
    feed.subscribe((e) => seen.push(e.id));
    feed.record(BASE);
    expect(seen).toEqual([1]);
  });

  it('clear empties the buffer, but the ids keep increasing', () => {
    const feed = new LiveFeed();
    fill(feed, 2);
    feed.clear();
    expect(feed.size()).toBe(0);
    expect(feed.record(BASE).id).toBe(3);
  });
});
