/**
 * What it is: deterministic calculations over an account's balance and statement in a period.
 * Why it exists: it is the SOURCE OF THE NUMBERS for the summary agent. The language model only writes the text;
 *   balance, inflows, outflows and percentages always come from here (tested), never "made up" by the model.
 * Used by: BalanceSummaryAgent (and the read-only tools it offers the model).
 */
import type { Transaction } from '../domain/entities/Transaction.ts';
import type { TransactionCategory, TransactionDirection, TransactionKind, TransactionType } from '../domain/enums.ts';
import { NotFoundError } from '../domain/errors.ts';
import type { IAccountRepository } from '../repositories/interfaces/IAccountRepository.ts';
import type { IChargeRepository } from '../repositories/interfaces/IChargeRepository.ts';
import type { ITransactionRepository } from '../repositories/interfaces/ITransactionRepository.ts';

/** Accepted periods: last 7 days, last 30 days or current month (up to now). */
export const SUMMARY_PERIODS = ['7d', '30d', 'month'] as const;
export type SummaryPeriod = (typeof SUMMARY_PERIODS)[number];

/** The search can also look at the whole history ("all"). */
export const SEARCH_PERIODS = [...SUMMARY_PERIODS, 'all'] as const;
export type SearchPeriod = (typeof SEARCH_PERIODS)[number];
export const MAX_SEARCH_RESULTS = 20;

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_BY_PERIOD = { '7d': 7, '30d': 30 } as const;
const BRASILIA_OFFSET_MS = -3 * 60 * 60 * 1000; // fixed UTC-3
const TOP_CATEGORIES = 3;
const TOP_TRANSACTIONS = 3;
const PERCENT = 100;
/** Cap on entries read per period — way more than enough for the demo volume. */
const MAX_TRANSACTIONS_PER_PERIOD = 10_000;

export interface DateRange {
  from: string;
  to: string;
}

export interface CategorySpending {
  category: TransactionCategory;
  totalCents: number;
  /** Share of total outflows, as an integer %. */
  sharePercent: number;
}

export interface TransactionHighlight {
  id: string;
  /** Income/expense kind (SALARY, RENT...). */
  kind: TransactionKind;
  description: string;
  counterpartyName: string | null;
  direction: TransactionDirection;
  category: TransactionCategory;
  amountCents: number;
  createdAt: string;
}

/** Everything the agent needs — the same numbers returned in `figures` in the response. */
export interface BalanceInsights {
  accountId: string;
  period: SummaryPeriod;
  range: DateRange;
  balanceCents: number;
  inflowCents: number;
  outflowCents: number;
  netCents: number;
  transactionCount: number;
  previousPeriod: { range: DateRange; inflowCents: number; outflowCents: number };
  /** % change in outflows vs. the previous period; null when the previous period had no outflows. */
  outflowChangePercent: number | null;
  topSpendingCategories: CategorySpending[];
  largestTransactions: TransactionHighlight[];
  pendingCharges: { count: number; totalCents: number };
}

/** Statement search criteria (all optional, except period, sort and limit). */
export interface TransactionSearch {
  period: SearchPeriod;
  direction?: TransactionDirection;
  category?: TransactionCategory;
  type?: TransactionType;
  /** Income/expense kind (e.g., RENT, SALARY). */
  kind?: TransactionKind;
  /** Text searched in the description or in the name of who paid/received (ignores case and accents). */
  text?: string;
  minAmountCents?: number;
  maxAmountCents?: number;
  sort: 'recent' | 'largest';
  limit: number;
}

/** Search result: totals over EVERYTHING that matches the filter + the first items. */
export interface TransactionSearchResult {
  period: SearchPeriod;
  range: DateRange | null;
  count: number;
  totalCents: number;
  items: TransactionHighlight[];
}

/** "Uber", "UBER" and "úber" become "uber": comparison without case and without accents. */
export function normalizeForSearch(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export class BalanceInsightsService {
  constructor(
    private readonly accounts: IAccountRepository,
    private readonly transactions: ITransactionRepository,
    private readonly charges: IChargeRepository,
    /** Injectable clock: in tests, "now" is a fixed date. */
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Current balance. */
  balance(accountId: string): { balanceCents: number; asOf: string } {
    return { balanceCents: this.getAccount(accountId).balance.cents, asOf: this.now().toISOString() };
  }

  /** Full summary of the period (inflows, outflows, categories, largest entries, pending charges). */
  insights(accountId: string, period: SummaryPeriod): BalanceInsights {
    const account = this.getAccount(accountId);
    const { current, previous } = this.rangesFor(period);
    const currentTransactions = this.effectiveTransactions(accountId, current, true);
    const previousTransactions = this.effectiveTransactions(accountId, previous, false);

    const inflowCents = sumBy(currentTransactions, 'CREDIT');
    const outflowCents = sumBy(currentTransactions, 'DEBIT');
    const previousOutflow = sumBy(previousTransactions, 'DEBIT');

    return {
      accountId,
      period,
      range: current,
      balanceCents: account.balance.cents,
      inflowCents,
      outflowCents,
      netCents: inflowCents - outflowCents,
      transactionCount: currentTransactions.length,
      previousPeriod: { range: previous, inflowCents: sumBy(previousTransactions, 'CREDIT'), outflowCents: previousOutflow },
      outflowChangePercent: percentChange(previousOutflow, outflowCents),
      topSpendingCategories: topCategories(currentTransactions, outflowCents),
      largestTransactions: largest(currentTransactions, TOP_TRANSACTIONS),
      pendingCharges: this.pendingCharges(accountId),
    };
  }

  /** Largest entries of the period (inflows and outflows). */
  topTransactions(accountId: string, period: SummaryPeriod, limit: number): TransactionHighlight[] {
    this.getAccount(accountId);
    return largest(this.effectiveTransactions(accountId, this.rangesFor(period).current, true), limit);
  }

  /**
   * Statement search with filters. `count` and `totalCents` consider all matching entries;
   * `items` only brings the first ones (up to MAX_SEARCH_RESULTS). Answers questions like
   * "how much did I spend on Uber this month?" without the model having to add anything up.
   */
  searchTransactions(accountId: string, search: TransactionSearch): TransactionSearchResult {
    this.getAccount(accountId);
    const range = search.period === 'all' ? null : this.rangesFor(search.period).current;
    const text = search.text ? normalizeForSearch(search.text) : '';
    const matches = this.effectiveTransactions(accountId, range, true).filter(
      (transaction) =>
        (!search.direction || transaction.direction === search.direction) &&
        (!search.category || transaction.category === search.category) &&
        (!search.type || transaction.type === search.type) &&
        (!search.kind || transaction.kind === search.kind) &&
        (search.minAmountCents === undefined || transaction.amount.cents >= search.minAmountCents) &&
        (search.maxAmountCents === undefined || transaction.amount.cents <= search.maxAmountCents) &&
        (!text || normalizeForSearch(`${transaction.description} ${transaction.counterpartyName ?? ''}`).includes(text)),
    );
    const limit = Math.min(Math.max(1, Math.trunc(search.limit)), MAX_SEARCH_RESULTS);
    const ordered = search.sort === 'largest' ? largest(matches, limit) : matches.slice(0, limit).map(toHighlight);
    return {
      period: search.period,
      range,
      count: matches.length,
      totalCents: matches.reduce((sum, transaction) => sum + transaction.amount.cents, 0),
      items: ordered,
    };
  }

  /** Names of who paid/received in the history (no repeats) — used by the chat's demo mode. */
  counterparties(accountId: string): string[] {
    const names = this.effectiveTransactions(accountId, null, true).map((transaction) => transaction.counterpartyName);
    return [...new Set(names.filter((name): name is string => Boolean(name)))];
  }

  /**
   * Every counterparty name and free-text description in the history, reversed entries included.
   * Used to keep them out of agent telemetry.
   */
  personalTexts(accountId: string): { names: string[]; descriptions: string[] } {
    this.getAccount(accountId);
    const { items } = this.transactions.list({ accountId }, { page: 1, limit: MAX_TRANSACTIONS_PER_PERIOD });
    const names = items.map((transaction) => transaction.counterpartyName).filter((name): name is string => Boolean(name));
    const descriptions = items.map((transaction) => transaction.description).filter(Boolean);
    return { names: [...new Set(names)], descriptions: [...new Set(descriptions)] };
  }

  private getAccount(accountId: string) {
    const account = this.accounts.findById(accountId);
    if (!account) throw new NotFoundError('Conta', accountId);
    return account;
  }

  /**
   * Entries that "count" in the period. Reversals and reversed transactions cancel each other out,
   * so both sides are left out (otherwise a returned purchase would show up as both spending and income).
   */
  private effectiveTransactions(accountId: string, range: DateRange | null, includesNow: boolean): Transaction[] {
    // The repository filter excludes the end (`to`). The current period ends "now" and must include it (+1 ms);
    // the previous one ends where the current one starts, so it can't include the end (or it would be counted twice).
    // Without `range`, it looks at the whole history.
    const end = range && includesNow ? new Date(new Date(range.to).getTime() + 1).toISOString() : range?.to;
    const { items } = this.transactions.list(
      { accountId, from: range?.from, to: end },
      { page: 1, limit: MAX_TRANSACTIONS_PER_PERIOD },
    );
    return items.filter((transaction) => transaction.type !== 'REVERSAL' && transaction.status !== 'REVERSED');
  }

  private pendingCharges(accountId: string): { count: number; totalCents: number } {
    const { items } = this.charges.list(
      { accountId, status: 'PENDING' },
      { page: 1, limit: MAX_TRANSACTIONS_PER_PERIOD },
    );
    return { count: items.length, totalCents: items.reduce((sum, charge) => sum + charge.amount.cents, 0) };
  }

  /** Current period and the previous one of the same length, for comparison. */
  private rangesFor(period: SummaryPeriod): { current: DateRange; previous: DateRange } {
    const now = this.now();
    if (period === 'month') {
      const monthStart = startOfMonthInBrasilia(now, 0);
      const previousStart = startOfMonthInBrasilia(now, -1);
      const elapsedMs = now.getTime() - monthStart.getTime();
      return {
        current: toRange(monthStart, now),
        previous: toRange(previousStart, new Date(previousStart.getTime() + elapsedMs)),
      };
    }
    const lengthMs = DAYS_BY_PERIOD[period] * ONE_DAY_MS;
    const currentStart = new Date(now.getTime() - lengthMs);
    return {
      current: toRange(currentStart, now),
      previous: toRange(new Date(currentStart.getTime() - lengthMs), currentStart),
    };
  }
}

function toRange(from: Date, to: Date): DateRange {
  return { from: from.toISOString(), to: to.toISOString() };
}

/** First instant of the month in Brasília time (`monthOffset` -1 = previous month). */
function startOfMonthInBrasilia(now: Date, monthOffset: number): Date {
  const local = new Date(now.getTime() + BRASILIA_OFFSET_MS);
  const startLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + monthOffset, 1);
  return new Date(startLocal - BRASILIA_OFFSET_MS);
}

function sumBy(transactions: Transaction[], direction: TransactionDirection): number {
  return transactions
    .filter((transaction) => transaction.direction === direction)
    .reduce((sum, transaction) => sum + transaction.amount.cents, 0);
}

/** Rounded percentage change; with no comparison base (previous = 0), returns null. */
function percentChange(previous: number, current: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * PERCENT);
}

function topCategories(transactions: Transaction[], outflowCents: number): CategorySpending[] {
  const totals = new Map<TransactionCategory, number>();
  for (const transaction of transactions) {
    if (transaction.direction !== 'DEBIT') continue;
    totals.set(transaction.category, (totals.get(transaction.category) ?? 0) + transaction.amount.cents);
  }
  return [...totals.entries()]
    .sort(([, a], [, b]) => b - a)
    .slice(0, TOP_CATEGORIES)
    .map(([category, totalCents]) => ({
      category,
      totalCents,
      sharePercent: Math.round((totalCents / outflowCents) * PERCENT),
    }));
}

function largest(transactions: Transaction[], limit: number): TransactionHighlight[] {
  return [...transactions]
    .sort((a, b) => b.amount.cents - a.amount.cents)
    .slice(0, limit)
    .map(toHighlight);
}

function toHighlight(transaction: Transaction): TransactionHighlight {
  return {
    id: transaction.id,
    kind: transaction.kind,
    description: transaction.description,
    counterpartyName: transaction.counterpartyName,
    direction: transaction.direction,
    category: transaction.category,
    amountCents: transaction.amount.cents,
    createdAt: transaction.createdAt,
  };
}
