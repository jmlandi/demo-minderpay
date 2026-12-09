/**
 * What it is: tests of BalanceInsightsService — the source of the agent's numbers.
 */
import { describe, expect, it } from 'vitest';
import type { TransactionCategory } from '../../../src/domain/enums.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * ONE_DAY_MS).toISOString();

/** Builds a history in chronological order (the balance depends on the order). */
function worldWithHistory() {
  const world = createFakeWorld(NOW);
  const { ledger } = world.services;
  const accountId = world.personAccount.id;
  const spend = (days: number, cents: number, category: TransactionCategory, description: string) =>
    ledger.record({
      accountId,
      type: 'CARD_PURCHASE',
      direction: 'DEBIT',
      amount: Money.fromCents(cents),
      category,
      description,
      occurredAt: daysAgo(days),
    });

  ledger.record({
    accountId,
    type: 'DEPOSIT',
    direction: 'CREDIT',
    amount: Money.fromCents(200_000),
    category: 'INCOME',
    description: 'Salário',
    occurredAt: daysAgo(40), // outside both 7-day periods
  });
  spend(10, 10_000, 'FOOD', 'Mercado anterior'); // previous period (7–14 days ago)
  ledger.record({
    accountId,
    type: 'DEPOSIT',
    direction: 'CREDIT',
    amount: Money.fromCents(50_000),
    category: 'INCOME',
    description: 'Freela',
    occurredAt: daysAgo(3),
  });
  spend(2, 8_000, 'FOOD', 'Mercado');
  spend(2, 4_000, 'FOOD', 'Restaurante');
  spend(1, 3_000, 'TRANSPORT', 'Aplicativo');
  spend(1, 2_000, 'LEISURE', 'Cinema');
  spend(1, 1_000, 'SHOPPING', 'Livro');
  const reversed = spend(1, 9_999, 'SHOPPING', 'Compra devolvida');
  ledger.reverse(reversed.id, 'reversal-key-1');
  return world;
}

describe('BalanceInsightsService', () => {
  it("adds up the period's inflows and outflows, ignoring reversed purchases", () => {
    const { services, personAccount } = worldWithHistory();
    const insights = services.insights.insights(personAccount.id, '7d');
    expect(insights.inflowCents).toBe(50_000);
    expect(insights.outflowCents).toBe(18_000);
    expect(insights.netCents).toBe(32_000);
    expect(insights.transactionCount).toBe(6);
    expect(insights.balanceCents).toBe(personAccount.balance.cents);
  });

  it("top 3 spending categories with each one's share", () => {
    const { services, personAccount } = worldWithHistory();
    expect(services.insights.insights(personAccount.id, '7d').topSpendingCategories).toEqual([
      { category: 'FOOD', totalCents: 12_000, sharePercent: 67 },
      { category: 'TRANSPORT', totalCents: 3_000, sharePercent: 17 },
      { category: 'LEISURE', totalCents: 2_000, sharePercent: 11 },
    ]);
  });

  it('compares outflows with the previous period of the same length', () => {
    const { services, personAccount } = worldWithHistory();
    const insights = services.insights.insights(personAccount.id, '7d');
    expect(insights.previousPeriod.outflowCents).toBe(10_000);
    expect(insights.outflowChangePercent).toBe(80);
  });

  it('the change is null when the previous period had no outflows', () => {
    const { services, personAccount } = worldWithHistory();
    expect(services.insights.insights(personAccount.id, '30d').outflowChangePercent).toBeNull();
  });

  it('3 largest entries, from largest to smallest', () => {
    const { services, personAccount } = worldWithHistory();
    const largest = services.insights.insights(personAccount.id, '7d').largestTransactions;
    expect(largest.map((item) => [item.description, item.amountCents])).toEqual([
      ['Freela', 50_000],
      ['Mercado', 8_000],
      ['Restaurante', 4_000],
    ]);
  });

  it('the current month starts on day 1 (Brasília time) and counts pending charges', () => {
    const { services, merchantAccount } = worldWithHistory();
    services.charges.create(merchantAccount.id, { amountCents: 7_000, method: 'PIX', installments: 1, description: 'A' });
    services.charges.create(merchantAccount.id, { amountCents: 3_000, method: 'PIX', installments: 1, description: 'B' });
    const insights = services.insights.insights(merchantAccount.id, 'month');
    expect(insights.range.from).toBe('2026-12-01T03:00:00.000Z');
    expect(insights.previousPeriod.range).toEqual({
      from: '2026-11-01T03:00:00.000Z',
      to: '2026-11-10T12:00:00.000Z',
    });
    expect(insights.pendingCharges).toEqual({ count: 2, totalCents: 10_000 });
  });
});

describe('BalanceInsightsService.searchTransactions', () => {
  it('text search ignoring case and accents, with the total of everything that matches', () => {
    const { services, personAccount } = worldWithHistory();
    const result = services.insights.searchTransactions(personAccount.id, {
      period: '7d',
      text: 'MERCADO',
      sort: 'recent',
      limit: 5,
    });
    expect(result.count).toBe(1);
    expect(result.totalCents).toBe(8_000);
  });

  it('filters by direction and category and sorts by largest, respecting the limit', () => {
    const { services, personAccount } = worldWithHistory();
    const result = services.insights.searchTransactions(personAccount.id, {
      period: '7d',
      direction: 'DEBIT',
      category: 'FOOD',
      sort: 'largest',
      limit: 1,
    });
    expect(result.count).toBe(2);
    expect(result.totalCents).toBe(12_000);
    expect(result.items.map((item) => item.description)).toEqual(['Mercado']);
  });

  it('"all" looks at the whole history and reversals stay out', () => {
    const { services, personAccount } = worldWithHistory();
    const all = services.insights.searchTransactions(personAccount.id, { period: 'all', sort: 'recent', limit: 20 });
    expect(all.count).toBe(8); // 2 inflows + 6 purchases; the returned purchase and its reversal stay out
    const returned = services.insights.searchTransactions(personAccount.id, {
      period: 'all',
      text: 'devolvida',
      sort: 'recent',
      limit: 5,
    });
    expect(returned.count).toBe(0);
  });

  it('lists the names of who paid/received, without repeats', () => {
    const { services, personAccount } = worldWithHistory();
    expect(services.insights.counterparties(personAccount.id)).toEqual([]);
  });
});
