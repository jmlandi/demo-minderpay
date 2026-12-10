/**
 * What it is: tests of the 90-day seed story, run against a fake ledger (no database, no network).
 * Why it exists: the story must tell its arc: Marina's personal account is busiest in month 1, the café's in month 3,
 *   and every entry stays inside the 90-day window with its links intact.
 * Used by: `npm test`.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildSeedHistory, createRandom, HISTORY_DAYS, monthIndex, type SeedHistoryContext } from '../../../src/database/seedHistory.ts';
import { createDefaultFeeRegistry } from '../../../src/services/fees/index.ts';
import type { LedgerEntry } from '../../../src/services/LedgerService.ts';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 10, 12, 0);
const SEED = 20_261_209;
const PERSONAL = 'account-marina';
const BUSINESS = 'account-cafe';

/** An entry as the fake ledger stores it: the ledger's fields plus an id. */
type Stored = LedgerEntry & { id: string; occurredAt: string };

/** Runs the whole story against a fake ledger, in time order, and returns the stored entries. */
function runStory(seed = SEED, now = NOW): Stored[] {
  const entries: Stored[] = [];
  const ctx: SeedHistoryContext = {
    now,
    random: createRandom(seed),
    personal: { accountId: PERSONAL, name: 'Marina Duarte', debitCardLast4: '1234' },
    business: { accountId: BUSINESS, name: 'Café Bom Grão Ltda' },
    fees: createDefaultFeeRegistry(),
    record: (entry) => {
      const id = randomUUID();
      entries.push({ ...entry, id, occurredAt: entry.occurredAt ?? '' } as Stored);
      return { id };
    },
  };
  for (const event of buildSeedHistory(ctx)) event.record(event.when.toISOString());
  return entries;
}

/** Whole calendar days between `now` and an instant (1 = yesterday). */
function calendarDaysBefore(now: Date, iso: string): number {
  const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((startOfDay(now) - startOfDay(new Date(iso))) / ONE_DAY_MS);
}

/** Entries per story month (M1, M2, M3) for one account. */
function countsFor(entries: Stored[], accountId: string): [number, number, number] {
  const counts: [number, number, number] = [0, 0, 0];
  for (const entry of entries.filter((item) => item.accountId === accountId)) {
    const month = monthIndex(NOW, entry.occurredAt);
    counts[month] = (counts[month] ?? 0) + 1;
  }
  return counts;
}

/** Entries as comparable values: ids replaced by their position, money in cents. */
function normalise(entries: Stored[]) {
  const positionById = new Map(entries.map((entry, index) => [entry.id, index]));
  return entries.map((entry) => ({
    ...entry,
    id: undefined,
    amount: entry.amount.cents,
    relatedTransactionId: entry.relatedTransactionId ? positionById.get(entry.relatedTransactionId) : null,
  }));
}

const findOne = (entries: Stored[], predicate: (entry: Stored) => boolean): Stored => {
  const found = entries.find(predicate);
  if (!found) throw new Error('expected an entry in the seeded story');
  return found;
};

describe('seed story: shape of the months', () => {
  const entries = runStory();

  it('busiest personal account in M1, then M2, then M3', () => {
    const [m1, m2, m3] = countsFor(entries, PERSONAL);
    expect(m1).toBeGreaterThan(m2);
    expect(m2).toBeGreaterThan(m3);
  });

  it('busiest business account in M3, then M2, then M1', () => {
    const [m1, m2, m3] = countsFor(entries, BUSINESS);
    expect(m3).toBeGreaterThan(m2);
    expect(m2).toBeGreaterThan(m1);
  });

  it('personal beats business in M1, and business beats personal in M3', () => {
    const [personalM1, , personalM3] = countsFor(entries, PERSONAL);
    const [businessM1, , businessM3] = countsFor(entries, BUSINESS);
    expect(personalM1).toBeGreaterThan(businessM1);
    expect(businessM3).toBeGreaterThan(personalM3);
  });

  it('keeps every entry between 1 and 90 days before now', () => {
    for (const entry of entries) {
      const days = calendarDaysBefore(NOW, entry.occurredAt);
      expect(days).toBeGreaterThanOrEqual(1);
      expect(days).toBeLessThanOrEqual(HISTORY_DAYS);
    }
  });

  it('records the entries in time order', () => {
    const times = entries.map((entry) => new Date(entry.occurredAt).getTime());
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });
});

describe('seed story: the plot', () => {
  const entries = runStory();

  it('pays salary only on the two month starts, never in M3', () => {
    const salaries = entries.filter((entry) => entry.accountId === PERSONAL && entry.kind === 'SALARY');
    expect(salaries).toHaveLength(2);
    expect(salaries.every((entry) => monthIndex(NOW, entry.occurredAt) !== 2)).toBe(true);
  });

  it('links the owner draw in M3 to the café Pix it came from', () => {
    const draw = findOne(entries, (entry) => entry.accountId === PERSONAL && entry.kind === 'PIX_RECEIVED');
    const sent = findOne(entries, (entry) => entry.accountId === BUSINESS && entry.kind === 'PIX_SENT' && entry.description === 'Pró-labore');
    expect(monthIndex(NOW, draw.occurredAt)).toBe(2);
    expect(draw.relatedTransactionId).toBe(sent.id);
  });

  it('makes the first café entry the capital from Marina, linked to her "Aporte inicial" Pix', () => {
    const [first] = entries.filter((entry) => entry.accountId === BUSINESS);
    const sent = findOne(entries, (entry) => entry.accountId === PERSONAL && entry.description === 'Aporte inicial');
    expect(first?.kind).toBe('CAPITAL_CONTRIBUTION');
    expect(first?.relatedTransactionId).toBe(sent.id);
  });

  it('links every fee to a sale', () => {
    const fees = entries.filter((entry) => entry.type === 'FEE');
    expect(fees.length).toBeGreaterThan(0);
    for (const fee of fees) {
      const sale = entries.find((entry) => entry.id === fee.relatedTransactionId);
      expect(sale?.kind).toBe('SALE');
    }
  });
});

describe('seed story: balances', () => {
  const entries = runStory();

  it('never takes an account below zero', () => {
    const balances = new Map<string, number>();
    for (const entry of entries) {
      const signed = entry.direction === 'CREDIT' ? entry.amount.cents : -entry.amount.cents;
      const balance = (balances.get(entry.accountId) ?? 0) + signed;
      balances.set(entry.accountId, balance);
      expect(balance, `${entry.accountId} after ${entry.type} on ${entry.occurredAt}`).toBeGreaterThanOrEqual(0);
    }
  });

  it('puts the savings on day 90, inside M1', () => {
    const savings = findOne(entries, (entry) => entry.accountId === PERSONAL && entry.kind === 'DEPOSIT');
    expect(calendarDaysBefore(NOW, savings.occurredAt)).toBe(HISTORY_DAYS);
    expect(monthIndex(NOW, savings.occurredAt)).toBe(0);
  });
});

describe('seed story: determinism and the random source', () => {
  it('gives the same entries for the same seed and now', () => {
    expect(normalise(runStory())).toEqual(normalise(runStory()));
  });

  it('keeps random values inside their ranges', () => {
    const random = createRandom(SEED);
    for (let i = 0; i < 200; i += 1) {
      const value = random.between(3, 7);
      expect(value).toBeGreaterThanOrEqual(3);
      expect(value).toBeLessThanOrEqual(7);
    }
    expect(['a', 'b']).toContain(random.pick(['a', 'b']));
    expect(typeof random.chance(0.5)).toBe('boolean');
  });
});
