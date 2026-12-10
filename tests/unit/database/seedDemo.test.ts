/**
 * What it is: tests of the demo seed (seedDemoData) on an in-memory database.
 * Why it exists: the seed must fill an empty database with the demo story and add nothing to a database that already has data.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { SilentTracker } from '../../../src/analytics/SilentTracker.ts';
import { IN_MEMORY, openDatabase } from '../../../src/database/connection.ts';
import { runMigrations } from '../../../src/database/migrate.ts';
import { seedDemoData } from '../../../src/database/seedDemo.ts';

const NOW = new Date(2026, 11, 10, 12, 0);

describe('seedDemoData', () => {
  it('fills an empty database with the two demo customers and the story', () => {
    const db = openDatabase(IN_MEMORY);
    runMigrations(db);
    const summary = seedDemoData(db, { now: NOW, analytics: new SilentTracker() });

    expect(summary).not.toBeNull();
    expect(summary?.personal.name).toBe('Marina Duarte');
    expect(summary?.business.name).toBe('Café Bom Grão Ltda');
    expect(summary?.personal.entries).toBeGreaterThan(0);
    expect(summary?.pendingDescription).toBe('Mesa para evento corporativo');
    expect(summary?.days).toBe(90);
    db.close();
  });

  it('adds nothing when the database already has customers', () => {
    const db = openDatabase(IN_MEMORY);
    runMigrations(db);
    seedDemoData(db, { now: NOW, analytics: new SilentTracker() });
    const before = (db.prepare('SELECT COUNT(*) AS n FROM transactions').get() as { n: number }).n;

    expect(seedDemoData(db, { now: NOW, analytics: new SilentTracker() })).toBeNull();
    expect((db.prepare('SELECT COUNT(*) AS n FROM customers').get() as { n: number }).n).toBe(2);
    expect((db.prepare('SELECT COUNT(*) AS n FROM transactions').get() as { n: number }).n).toBe(before);
    db.close();
  });
});
