/**
 * What it is: the tools the model can call — all READ-ONLY.
 * Why it exists: with "tool use" Claude asks for data instead of making it up.
 *   Docs: https://docs.claude.com/en/docs/agents-and-tools/tool-use/overview
 * Guardrails in this file:
 *   - no tool moves money;
 *   - the `accountId` is fixed here, in code (it comes from the route/session); the model can't pick another account;
 *   - no document, email or phone in the results.
 *   Amounts come out formatted in the conversation's language ("R$ 1.234,56" or "R$1,234.56"), as do
 *   category names — the model copies the ready text into the answer.
 * Used by: AnthropicLlmClient (definitions + execution) and BalanceSummaryAgent (builds the toolbox).
 */
import type Anthropic from '@anthropic-ai/sdk';
import {
  type BalanceInsights,
  type BalanceInsightsService,
  SUMMARY_PERIODS,
  type SummaryPeriod,
  type TransactionHighlight,
} from '../services/BalanceInsightsService.ts';
import { createI18n } from '../i18n/index.ts';
import { DEFAULT_LOCALE, type Locale } from '../i18n/locales.ts';
import { type CounterpartyLabeler, createCounterpartyLabeler } from './counterpartyLabels.ts';

const MAX_TOP_TRANSACTIONS = 5;

/** Read functions already "bound" to an account. */
export interface ReadOnlyToolbox {
  getBalance(): unknown;
  getPeriodSummary(period: SummaryPeriod): unknown;
  listTopTransactions(period: SummaryPeriod, limit: number): unknown;
  /** Labels the names of this run ("Contato 1"); telemetry uses the same labels as the model. */
  counterpartyLabel: CounterpartyLabeler;
}

/**
 * Creates the toolbox of ONE account. Amounts also come out already formatted in reais,
 * so the model copies the ready text instead of doing math.
 */
export function createToolbox(
  insights: BalanceInsightsService,
  accountId: string,
  locale: Locale = DEFAULT_LOCALE,
): ReadOnlyToolbox {
  const counterpartyLabel = createCounterpartyLabeler(locale);
  return {
    counterpartyLabel,
    getBalance() {
      return formatBalance(insights.balance(accountId), locale);
    },
    getPeriodSummary(period) {
      return formatPeriodSummary(insights.insights(accountId, period), locale);
    },
    listTopTransactions(period, limit) {
      const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), MAX_TOP_TRANSACTIONS);
      return insights
        .topTransactions(accountId, period, safeLimit)
        .map((item) => formatTransactionForModel(item, locale, counterpartyLabel));
    },
  };
}

/** Balance in the format sent to the model. */
export function formatBalance({ balanceCents, asOf }: { balanceCents: number; asOf: string }, locale: Locale) {
  return { balance: createI18n(locale).fmt.money(balanceCents), balanceCents, asOf };
}

/** Period summary in the format sent to the model (amounts already in reais). */
export function formatPeriodSummary(data: BalanceInsights, locale: Locale) {
  const { t, fmt } = createI18n(locale);
  return {
    period: data.period,
    inflow: fmt.money(data.inflowCents),
    outflow: fmt.money(data.outflowCents),
    net: fmt.money(data.netCents),
    previousOutflow: fmt.money(data.previousPeriod.outflowCents),
    outflowChangePercent: data.outflowChangePercent,
    topSpendingCategories: data.topSpendingCategories.map((item) => ({
      category: t.labels.categories[item.category],
      total: fmt.money(item.totalCents),
      sharePercent: item.sharePercent,
    })),
    pendingCharges: { count: data.pendingCharges.count, total: fmt.money(data.pendingCharges.totalCents) },
  };
}

/**
 * An entry in the format sent to the model (no internal ids). The description is only the translated kind:
 * free text can hold a name or an instruction, so it never reaches the model (decision 137).
 */
export function formatTransactionForModel(item: TransactionHighlight, locale: Locale, counterpartyLabel: CounterpartyLabeler) {
  const { t, fmt } = createI18n(locale);
  return {
    description: t.labels.transactionKinds[item.kind],
    counterparty: counterpartyLabel(item.counterpartyName),
    direction: t.labels.directions[item.direction],
    category: t.labels.categories[item.category],
    amount: fmt.money(item.amountCents),
    date: item.createdAt.slice(0, 10),
  };
}

export const periodProperty = {
  type: 'string',
  enum: [...SUMMARY_PERIODS],
  description: '"7d" = last 7 days, "30d" = last 30 days, "month" = current month up to today.',
} as const;

/**
 * Definitions sent to Claude. `strict: true` guarantees the arguments follow the schema.
 * Note: no tool receives `accountId`.
 */
export const TOOL_DEFINITIONS: Anthropic.Tool[] = [
  {
    name: 'get_balance',
    description: "The user's current account balance.",
    strict: true,
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'get_period_summary',
    description:
      'Inflows, outflows, net balance, change in outflows vs. the previous period, top spending categories and pending charges.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { period: periodProperty },
      required: ['period'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_top_transactions',
    description: `Largest entries of the period (inflows and outflows), from largest to smallest. Maximum ${MAX_TOP_TRANSACTIONS}.`,
    strict: true,
    input_schema: {
      type: 'object',
      properties: { period: periodProperty, limit: { type: 'integer', description: 'How many entries (1 to 5).' } },
      required: ['period', 'limit'],
      additionalProperties: false,
    },
  },
];

/** Runs the tool requested by the model. Unknown name or invalid argument becomes an error. */
export function runTool(toolbox: ReadOnlyToolbox, name: string, input: unknown): unknown {
  const args = (input ?? {}) as { period?: unknown; limit?: unknown };
  if (name === 'get_balance') return toolbox.getBalance();
  const period = parsePeriod(args.period);
  if (name === 'get_period_summary') return toolbox.getPeriodSummary(period);
  if (name === 'list_top_transactions') return toolbox.listTopTransactions(period, Number(args.limit ?? 3));
  throw new Error(`Unknown tool: ${name}`);
}

function parsePeriod(value: unknown): SummaryPeriod {
  const period = SUMMARY_PERIODS.find((candidate) => candidate === value);
  if (!period) throw new Error(`Invalid period: ${String(value)}`);
  return period;
}
