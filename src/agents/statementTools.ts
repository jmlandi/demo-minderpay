/**
 * What it is: READ-ONLY tools of the statement agent (entry search, balance, period summary).
 * Why it exists: with tool use, Claude asks for data instead of making it up.
 * Guardrails:
 *   - no tool moves money;
 *   - the `accountId` is fixed here (it comes from the session); the model doesn't pick the account;
 *   - each tool's input is validated with Zod before running (the model may get arguments wrong);
 *   - no document, email or phone in the results;
 *   - amounts and categories come out in the conversation's language.
 * Used by: AnthropicChatLlmClient (definitions + execution), MockChatLlmClient and StatementChatAgent.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import {
  TRANSACTION_CATEGORIES,
  TRANSACTION_DIRECTIONS,
  TRANSACTION_KINDS,
  TRANSACTION_TYPES,
} from '../domain/enums.ts';
import {
  type BalanceInsights,
  type BalanceInsightsService,
  MAX_SEARCH_RESULTS,
  SEARCH_PERIODS,
  SUMMARY_PERIODS,
  type SummaryPeriod,
  type TransactionSearch,
  type TransactionSearchResult,
} from '../services/BalanceInsightsService.ts';
import { createI18n } from '../i18n/index.ts';
import { DEFAULT_LOCALE, type Locale } from '../i18n/locales.ts';
import { type CounterpartyLabeler, createCounterpartyLabeler } from './counterpartyLabels.ts';
import { formatBalance, formatPeriodSummary, formatTransactionForModel, periodProperty } from './tools.ts';

const DEFAULT_SEARCH_LIMIT = 5;

/** Read access to the statement of ONE account (the numbers come from BalanceInsightsService). */
export interface StatementToolbox {
  balance(): { balanceCents: number; asOf: string };
  periodSummary(period: SummaryPeriod): BalanceInsights;
  search(criteria: TransactionSearch): TransactionSearchResult;
  /** Names of who paid/received — demo mode uses them to recognize "Uber", "Mercado Central"... */
  counterparties(): string[];
  /** Labels the names of this run ("Contato 1"); the same toolbox keeps the same labels across tool calls. */
  counterpartyLabel: CounterpartyLabeler;
}

/** Creates the toolbox bound to an account, for one agent run. */
export function createStatementToolbox(
  insights: BalanceInsightsService,
  accountId: string,
  locale: Locale = DEFAULT_LOCALE,
): StatementToolbox {
  return {
    balance: () => insights.balance(accountId),
    periodSummary: (period) => insights.insights(accountId, period),
    search: (criteria) => insights.searchTransactions(accountId, criteria),
    counterparties: () => insights.counterparties(accountId),
    counterpartyLabel: createCounterpartyLabeler(locale),
  };
}

/** Validation of the arguments the model sends to `search_transactions`. */
const searchInputSchema = z.object({
  period: z.enum(SEARCH_PERIODS).default('30d'),
  direction: z.enum(TRANSACTION_DIRECTIONS).optional(),
  category: z.enum(TRANSACTION_CATEGORIES).optional(),
  type: z.enum(TRANSACTION_TYPES).optional(),
  kind: z.enum(TRANSACTION_KINDS).optional(),
  text: z.string().trim().min(1).max(60).optional(),
  min_amount_cents: z.int().min(0).optional(),
  max_amount_cents: z.int().min(0).optional(),
  sort: z.enum(['recent', 'largest']).default('recent'),
  limit: z.int().min(1).max(MAX_SEARCH_RESULTS).default(DEFAULT_SEARCH_LIMIT),
});

const periodInputSchema = z.object({ period: z.enum(SUMMARY_PERIODS) });

/** Definitions sent to Claude. No tool receives `accountId`. */
export const STATEMENT_TOOL_DEFINITIONS: Anthropic.Tool[] = [
  {
    name: 'search_transactions',
    description:
      'Searches statement entries with filters. Returns count and total (in reais) of ALL matching entries, ' +
      `and the first items (up to ${MAX_SEARCH_RESULTS}). Use text for names like "Uber" or "Mercado".`,
    input_schema: {
      type: 'object',
      properties: {
        period: {
          type: 'string',
          enum: [...SEARCH_PERIODS],
          description: '"7d", "30d", "month" (current month up to today) or "all" (the whole history). Default: "30d".',
        },
        direction: { type: 'string', enum: [...TRANSACTION_DIRECTIONS], description: 'CREDIT = inflows, DEBIT = outflows.' },
        category: { type: 'string', enum: [...TRANSACTION_CATEGORIES] },
        type: { type: 'string', enum: [...TRANSACTION_TYPES] },
        kind: {
          type: 'string',
          enum: [...TRANSACTION_KINDS],
          description: 'Income/expense kind, e.g.: SALARY, RENT, SALE, SALE_FEE (fee on a sale).',
        },
        text: { type: 'string', description: 'Part of the description or of the name of who paid/received.' },
        min_amount_cents: { type: 'integer', description: 'Minimum amount, in cents.' },
        max_amount_cents: { type: 'integer', description: 'Maximum amount, in cents.' },
        sort: { type: 'string', enum: ['recent', 'largest'], description: 'Item order. Default: "recent".' },
        limit: { type: 'integer', description: `How many items to return (1 to ${MAX_SEARCH_RESULTS}). Default: 5.` },
      },
      additionalProperties: false,
    },
  },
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
];

/** Runs the tool requested by the model and returns the result already formatted (amounts in reais). */
export function runStatementTool(toolbox: StatementToolbox, name: string, input: unknown, locale: Locale): unknown {
  if (name === 'get_balance') return formatBalance(toolbox.balance(), locale);
  if (name === 'get_period_summary') {
    return formatPeriodSummary(toolbox.periodSummary(periodInputSchema.parse(input ?? {}).period), locale);
  }
  if (name === 'search_transactions') {
    const args = searchInputSchema.parse(input ?? {});
    const result = toolbox.search({
      period: args.period,
      direction: args.direction,
      category: args.category,
      type: args.type,
      kind: args.kind,
      text: args.text,
      minAmountCents: args.min_amount_cents,
      maxAmountCents: args.max_amount_cents,
      sort: args.sort,
      limit: args.limit,
    });
    return {
      period: result.period,
      count: result.count,
      total: createI18n(locale).fmt.money(result.totalCents),
      items: result.items.map((item) => formatTransactionForModel(item, locale, toolbox.counterpartyLabel)),
    };
  }
  throw new Error(`Unknown tool: ${name}`);
}
