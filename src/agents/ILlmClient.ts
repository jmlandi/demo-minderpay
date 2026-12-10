/**
 * What it is: contract for whoever "writes" the balance summary — Claude (LLM) or the template mock.
 * Why it exists: BalanceSummaryAgent doesn't know which of the two it's using; they can be swapped,
 *   and the mock serves as a backup when the LLM fails or there is no API key.
 * Used by: BalanceSummaryAgent; implemented by AnthropicLlmClient and MockLlmClient.
 */
import type { AgentTurnRecorder } from '../analytics/AgentTelemetry.ts';
import type { Locale } from '../i18n/locales.ts';
import type { BalanceInsights, SummaryPeriod } from '../services/BalanceInsightsService.ts';
import type { ReadOnlyToolbox } from './tools.ts';

export interface SummaryRequest {
  period: SummaryPeriod;
  /** Optional user question (e.g., "why did I spend more?"). */
  question?: string;
  /** Numbers already calculated for the requested period. */
  insights: BalanceInsights;
  /** Read-only tools, already bound to the user's account. */
  toolbox: ReadOnlyToolbox;
  /** Text language (the screen's; the API uses Portuguese). */
  locale: Locale;
  /** Optional: where the LLM client notes its model and tool calls for telemetry. */
  recorder?: AgentTurnRecorder;
  /** Aborted when the agent's deadline passes: the LLM client must stop calling the model. */
  signal?: AbortSignal;
}

export interface ILlmClient {
  /** Identifies who generated the text (shows up in the response as `source`). */
  readonly source: 'llm' | 'mock';
  /** Returns the summary text in the requested language. May throw: the agent handles the fallback. */
  summarize(request: SummaryRequest): Promise<string>;
}
