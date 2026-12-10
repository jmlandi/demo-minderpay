/**
 * What it is: tests of the workspace sweeper rules, with a fake registry and a fake clock.
 * Why it exists: the cleanup deletes user data, so the idle limits and the crowded-folder rule must be exact.
 * Used by: `npm test`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CROWDED_COUNT,
  IDLE_DELETE_MS,
  startSweeper,
  sweepWorkspaces,
} from '../../../src/workspaces/WorkspaceSweeper.ts';

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const NOW = Date.parse('2026-12-10T12:00:00Z');

/** A fake registry: a list of workspaces and a record of the deletes. */
function fakeRegistry(idleMs: number[]) {
  const infos = idleMs.map((idle, index) => ({ key: `key${index}`.padEnd(32, '0'), lastUsedMs: NOW - idle }));
  const deleted: string[] = [];
  return {
    infos,
    deleted,
    registry: {
      list: () => infos,
      deleteByKey: (key: string) => {
        deleted.push(key);
      },
    },
  };
}

describe('sweepWorkspaces: idle limit', () => {
  it('deletes a workspace idle for 3 days and 1 minute', () => {
    const fake = fakeRegistry([IDLE_DELETE_MS + MINUTE]);
    const result = sweepWorkspaces(fake.registry, NOW);
    expect(fake.deleted).toEqual([fake.infos[0]?.key]);
    expect(result).toEqual({ checked: 1, removed: 1 });
  });

  it('keeps a workspace idle for 2 days and 23 hours', () => {
    const fake = fakeRegistry([2 * DAY + 23 * 60 * 60 * 1000]);
    expect(sweepWorkspaces(fake.registry, NOW)).toEqual({ checked: 1, removed: 0 });
    expect(fake.deleted).toEqual([]);
  });
});

describe('sweepWorkspaces: crowded folder', () => {
  it('deletes workspaces idle for more than 1 day when there are 6', () => {
    // Six workspaces: one idle 2 days (goes), one idle 12 hours (stays), four recent.
    const fake = fakeRegistry([2 * DAY, 12 * 60 * 60 * 1000, 1000, 2000, 3000, 4000]);
    const result = sweepWorkspaces(fake.registry, NOW);
    expect(fake.deleted).toEqual([fake.infos[0]?.key]);
    expect(result).toEqual({ checked: 6, removed: 1 });
  });

  it('does not apply the 1-day rule when there are exactly 5', () => {
    expect(CROWDED_COUNT).toBe(5);
    const fake = fakeRegistry([2 * DAY, 1000, 2000, 3000, 4000]);
    expect(sweepWorkspaces(fake.registry, NOW)).toEqual({ checked: 5, removed: 0 });
    expect(fake.deleted).toEqual([]);
  });
});

describe('startSweeper', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sweeps once at start, then on each interval, and stops when told', () => {
    const fake = fakeRegistry([IDLE_DELETE_MS + MINUTE]);
    const log = vi.fn();
    const sweeper = startSweeper(fake.registry, { intervalMs: 1000, now: () => NOW, log });

    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenLastCalledWith('[workspaces] sweep: checked 1, removed 1');

    vi.advanceTimersByTime(1000);
    expect(log).toHaveBeenCalledTimes(2);

    sweeper.stop();
    vi.advanceTimersByTime(5000);
    expect(log).toHaveBeenCalledTimes(2);
  });

  it('logs the error name, not the message, when a sweep fails', () => {
    const registry = {
      list: () => {
        throw new TypeError('secret path /home/someone');
      },
      deleteByKey: () => {},
    };
    const log = vi.fn();
    const sweeper = startSweeper(registry, { intervalMs: 1000, now: () => NOW, log });
    sweeper.stop();
    expect(log).toHaveBeenCalledWith('[workspaces] sweep failed: TypeError');
    expect(log.mock.calls.flat().join(' ')).not.toContain('someone');
  });
});
