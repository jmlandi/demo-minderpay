/**
 * What it is: tests of the per-user workspace registry, against real files in a temporary folder.
 * Why it exists: each user needs their own database file, opened once, reset on demand, and removed completely on delete.
 * Used by: `npm test`.
 */
import { chmodSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseConnection } from '../../../src/database/connection.ts';
import { TOUCH_INTERVAL_MS, WorkspaceRegistry, type WorkspaceApp } from '../../../src/workspaces/WorkspaceRegistry.ts';

const SECRET = 'workspace-secret-for-tests-0123456789';
const ANA = 'ana@example.com';
const BIA = 'bia@example.com';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'workspaces-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** An app that counts its rows: each create call inserts one row into the workspace database. */
function countingApp(db: DatabaseConnection): WorkspaceApp {
  db.exec('CREATE TABLE IF NOT EXISTS marks (id INTEGER PRIMARY KEY)');
  db.prepare('INSERT INTO marks DEFAULT VALUES').run();
  return { fetch: () => new Response('ok') };
}

function registry(options: { now?: () => number; createApp?: (db: DatabaseConnection) => WorkspaceApp } = {}) {
  return new WorkspaceRegistry({ dir, secret: SECRET, createApp: options.createApp ?? countingApp, now: options.now });
}

function marks(db: DatabaseConnection): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM marks').get() as { n: number }).n;
}

describe('WorkspaceRegistry: keys and files', () => {
  it('gives the same workspace for a different case and extra spaces', () => {
    const reg = registry();
    expect(reg.open('  Ana@Example.com ')).toBe(reg.open(ANA));
  });

  it('gives different workspaces to different emails', () => {
    const reg = registry();
    expect(reg.open(ANA).key).not.toBe(reg.open(BIA).key);
  });

  it('names the file after the key, so no email or "@" appears on disk', () => {
    const reg = registry();
    const { key } = reg.open(ANA);
    // The open database also has its -wal and -shm side files; every name starts with the key.
    expect(readdirSync(dir).every((name) => name.startsWith(`${key}.db`))).toBe(true);
    expect(readdirSync(dir).join('')).not.toMatch(/@|example/);
  });

  it.skipIf(process.platform === 'win32')('keeps the folder and the database file private to the owner', () => {
    // The folder starts readable by others, so the test shows that the registry tightens it.
    chmodSync(dir, 0o755);
    const reg = registry();
    const { key } = reg.open(ANA);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(join(dir, `${key}.db`)).mode & 0o777).toBe(0o600);
  });

  it('creates the database on the first open and runs createApp once', () => {
    const createApp = vi.fn(countingApp);
    const reg = registry({ createApp });
    reg.open(ANA);
    reg.open(ANA);
    expect(createApp).toHaveBeenCalledTimes(1);
    expect(existsSync(join(dir, `${reg.keyFor(ANA)}.db`))).toBe(true);
  });

  it('reuses the open connection, so the data is kept between opens', () => {
    const seen: DatabaseConnection[] = [];
    const reg = registry({
      createApp: (db) => {
        seen.push(db);
        return countingApp(db);
      },
    });
    reg.open(ANA);
    reg.open(ANA);
    expect(seen).toHaveLength(1);
    expect(marks(seen[0] as DatabaseConnection)).toBe(1);
  });
});

describe('WorkspaceRegistry: reset, delete and key checks', () => {
  it('reset deletes the data and opens it again from scratch', () => {
    const seen: DatabaseConnection[] = [];
    const reg = registry({
      createApp: (db) => {
        seen.push(db);
        return countingApp(db);
      },
    });
    reg.open(ANA);
    reg.reset(ANA);
    expect(seen).toHaveLength(2);
    expect(marks(seen[1] as DatabaseConnection)).toBe(1);
  });

  it('delete removes the database and its -wal and -shm side files', () => {
    const reg = registry();
    const key = reg.keyFor(ANA);
    reg.open(ANA);
    // Close first: the side files of an open WAL database are memory-mapped and must not be overwritten.
    reg.closeAll();
    for (const suffix of ['-wal', '-shm']) {
      writeFileSync(join(dir, `${key}.db${suffix}`), '');
    }
    expect(readdirSync(dir)).toHaveLength(3);
    reg.delete(ANA);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('deleteByKey rejects a key with the wrong shape before any path is built', () => {
    const reg = registry();
    for (const bad of ['../../etc/passwd', 'A'.repeat(32), 'a'.repeat(31), 'ana@example.com']) {
      expect(() => reg.deleteByKey(bad)).toThrow('Invalid workspace key');
    }
  });

  it('opens a workspace again after closeAll', () => {
    const createApp = vi.fn(countingApp);
    const reg = registry({ createApp });
    reg.open(ANA);
    reg.closeAll();
    reg.open(ANA);
    expect(createApp).toHaveBeenCalledTimes(2);
  });
});

describe('WorkspaceRegistry: list and last-used time', () => {
  it('lists only workspace files and reports their last-used time', () => {
    let clock = Date.parse('2026-12-10T12:00:00Z');
    const reg = registry({ now: () => clock });
    reg.open(ANA);
    writeFileSync(join(dir, 'notes.txt'), 'not a workspace');
    const infos = reg.list();
    expect(infos).toHaveLength(1);
    expect(infos[0]?.key).toBe(reg.keyFor(ANA));
    expect(Math.abs((infos[0]?.lastUsedMs ?? 0) - clock)).toBeLessThan(2000);
    clock += 1;
  });

  it('touches the file at most once per minute', () => {
    let clock = Date.parse('2026-12-10T12:00:00Z');
    const reg = registry({ now: () => clock });
    const path = join(dir, `${reg.keyFor(ANA)}.db`);
    reg.open(ANA);

    const old = new Date(Date.parse('2026-12-01T00:00:00Z'));
    utimesSync(path, old, old);

    clock += TOUCH_INTERVAL_MS - 1;
    reg.open(ANA);
    expect(Math.abs(statSync(path).mtimeMs - old.getTime())).toBeLessThan(2000);

    clock += 1;
    reg.open(ANA);
    expect(Math.abs(statSync(path).mtimeMs - clock)).toBeLessThan(2000);
  });
});

describe('WorkspaceRegistry: onDelete hook', () => {
  it('runs on delete and deleteByKey with the key, but not on reset', () => {
    const removed: string[] = [];
    const reg = new WorkspaceRegistry({
      dir,
      secret: SECRET,
      createApp: countingApp,
      onDelete: (key) => removed.push(key),
    });
    const key = reg.keyFor(ANA);

    reg.open(ANA);
    reg.reset(ANA);
    expect(removed).toEqual([]);

    reg.delete(ANA);
    expect(removed).toEqual([key]);

    reg.open(ANA);
    reg.deleteByKey(key);
    expect(removed).toEqual([key, key]);
    expect(existsSync(join(dir, `${key}.db`))).toBe(false);
  });
});
