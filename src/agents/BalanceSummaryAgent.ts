/**
 * What it is: the balance summary agent — "how much I have, what came in, what went out, where it went
 *   and what deserves attention", in up to 4 sentences.
 * Why it exists: puts the pieces together safely:
 *   1. the numbers (`figures`) ALWAYS come from BalanceInsightsService, never from the model;
 *   2. the text comes from the LLM; if it fails or is slow, it falls back to the mock (the user always gets an answer);
 *   3. the final text is trimmed to at most 4 sentences;
 *   4. each request is reported to telemetry (text, model and tool calls, fallback), separate from the product events;
 *      the telemetry copy of the text has no counterparty names or descriptions.
 * Used by: agent controllers (API and screen).
 */
import { randomUUID } from 'node:crypto';
import { AgentTurnRecorder, type IAgentTelemetry, elapsedMs, errorTypeOf, NoopAgentTelemetry } from '../analytics/AgentTelemetry.ts';
import type { IAnalyticsTracker } from '../analytics/IAnalyticsTracker.ts';
import { DEFAULT_LOCALE, type Locale } from '../i18n/locales.ts';
import type {
  BalanceInsights,
  BalanceInsightsService,
  SummaryPeriod,
} from '../services/BalanceInsightsService.ts';
import { limitSentences, withTimeout } from './guardrails.ts';
import type { ILlmClient, SummaryRequest } from './ILlmClient.ts';
import { createTelemetryScrubber } from './telemetryText.ts';
import { createToolbox } from './tools.ts';

const MAX_SENTENCES = 4;
export const DEFAULT_AGENT_TIMEOUT_MS = 20_000;

export interface BalanceSummaryInput {
  /** Comes from the route or the session — never from the model. */
  accountId: string;
  period: SummaryPeriod;
  question?: string;
  /** Text language; Portuguese by default (the API doesn't send it). */
  locale?: Locale;
}

export interface BalanceSummary {
  summary: string;
  figures: BalanceInsights;
  /** Who wrote the text: Claude ("llm") or the template ("mock"). */
  source: 'llm' | 'mock';
}

export class BalanceSummaryAgent {
  constructor(
    private readonly insights: BalanceInsightsService,
    private readonly llm: ILlmClient,
    private readonly fallback: ILlmClient,
    private readonly analytics: IAnalyticsTracker,
    private readonly timeoutMs: number = DEFAULT_AGENT_TIMEOUT_MS,
    private readonly telemetry: IAgentTelemetry = new NoopAgentTelemetry(),
  ) {}

  /** Generates the summary. Throws NotFoundError if the account doesn't exist; LLM errors become the fallback. */
  async summarize(input: BalanceSummaryInput): Promise<BalanceSummary> {
    const started = performance.now();
    const figures = this.insights.insights(input.accountId, input.period);
    const locale = input.locale ?? DEFAULT_LOCALE;
    const toolbox = createToolbox(this.insights, input.accountId, locale);
    const scrubber = createTelemetryScrubber(this.insights.personalTexts(input.accountId), toolbox.counterpartyLabel);
    const recorder = new AgentTurnRecorder(scrubber.value);
    const request: SummaryRequest = {
      period: input.period,
      question: input.question,
      insights: figures,
      toolbox,
      locale,
      recorder,
    };

    const { text, source, fallbackErrorType } = await this.writeSummary(request);
    const summary = limitSentences(text, MAX_SENTENCES);
    this.analytics.track('agent_summary_requested', {
      accountId: input.accountId,
      period: input.period,
      source,
      hasQuestion: Boolean(input.question),
    });
    this.telemetry.recordTurn({
      agentName: 'balance-summary',
      accountId: input.accountId,
      sessionId: randomUUID(),
      // A summary is one request: its session ends with this turn.
      endsSession: true,
      source,
      latencyMs: elapsedMs(started),
      recorder,
      fallbackErrorType,
      userText: scrubber.text(input.question ?? ''),
      replyText: scrubber.text(summary),
      replyMessageId: randomUUID(),
    });
    return { summary, figures, source };
  }

  /** Tries the LLM with a deadline; on any failure, uses the fallback (mock). */
  private async writeSummary(
    request: SummaryRequest,
  ): Promise<{ text: string; source: 'llm' | 'mock'; fallbackErrorType: string | null }> {
    try {
      const text = await withTimeout((signal) => this.llm.summarize({ ...request, signal }), this.timeoutMs);
      return { text, source: this.llm.source, fallbackErrorType: null };
    } catch (error) {
      // We only log the error type (no user data) and carry on with the mock.
      const errorType = errorTypeOf(error);
      console.warn(`[agent] LLM unavailable, using mock: ${errorType}`);
      const text = await this.fallback.summarize(request);
      return { text, source: this.fallback.source, fallbackErrorType: errorType };
    }
  }
}

/** Re-exported for whoever already imported it from here. */
export { limitSentences };
