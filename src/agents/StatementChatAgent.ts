/**
 * What it is: the MindersPay statement Agent — talks about the account's movements.
 * Why it exists: puts the pieces together safely:
 *   1. the conversation is saved (the user reviews it and the agent has context);
 *   2. the account comes from the session/route — never from the model — and the tools only read;
 *   3. if Claude fails or is slow, demo mode answers (the user always gets an answer);
 *   4. the answer is trimmed to at most 5 sentences;
 *   5. each turn is reported to telemetry (model and tool calls, fallback), separate from the product events.
 * Used by: chat controllers (Statement screen and API).
 */
import { AgentTurnRecorder, type IAgentTelemetry, elapsedMs, errorTypeOf, NoopAgentTelemetry } from '../analytics/AgentTelemetry.ts';
import type { IAnalyticsTracker } from '../analytics/IAnalyticsTracker.ts';
import { ChatMessage } from '../domain/entities/ChatMessage.ts';
import { DEFAULT_LOCALE, type Locale } from '../i18n/locales.ts';
import type { IChatRepository } from '../repositories/interfaces/IChatRepository.ts';
import type { BalanceInsightsService } from '../services/BalanceInsightsService.ts';
import { limitSentences, withTimeout } from './guardrails.ts';
import type { ChatRequest, IChatLlmClient } from './IChatLlmClient.ts';
import { createStatementToolbox } from './statementTools.ts';

const MAX_SENTENCES = 5;
/** How many previous messages go as context to the model (5 questions + 5 answers). */
const CONTEXT_MESSAGES = 10;
/** How many messages the screen shows. */
const DISPLAY_MESSAGES = 50;
export const DEFAULT_CHAT_TIMEOUT_MS = 20_000;
/** Demo answers name real counterparties, so the live model gets this placeholder for them instead. */
const DEMO_CONTEXT_PLACEHOLDER = '(earlier answer from demo mode, not shown)';

/** What the live model may see of a stored message as context. */
function contextContent(message: ChatMessage): string {
  return message.role === 'assistant' && message.source === 'mock' ? DEMO_CONTEXT_PLACEHOLDER : message.content;
}

export class StatementChatAgent {
  constructor(
    private readonly insights: BalanceInsightsService,
    private readonly chats: IChatRepository,
    private readonly llm: IChatLlmClient,
    private readonly fallback: IChatLlmClient,
    private readonly analytics: IAnalyticsTracker,
    private readonly timeoutMs: number = DEFAULT_CHAT_TIMEOUT_MS,
    private readonly telemetry: IAgentTelemetry = new NoopAgentTelemetry(),
  ) {}

  /** Messages of the account's current conversation (empty if it hasn't chatted yet). */
  conversation(accountId: string): ChatMessage[] {
    const conversationId = this.chats.findCurrentConversationId(accountId);
    return conversationId ? this.chats.listMessages(conversationId, DISPLAY_MESSAGES) : [];
  }

  /**
   * Receives a question, stores it, answers (in the requested language) and stores the answer.
   * Nonexistent account → NotFoundError.
   */
  async ask(accountId: string, question: string, locale: Locale = DEFAULT_LOCALE): Promise<ChatMessage> {
    const started = performance.now();
    this.insights.balance(accountId); // validates the account before storing anything
    const conversationId = this.chats.findCurrentConversationId(accountId) ?? this.chats.createConversation(accountId);
    // Counted before this question is stored. The context below is capped, so it can't give the turn number.
    const messagesBefore = this.chats.countMessages(conversationId);
    const history = this.chats
      .listMessages(conversationId, CONTEXT_MESSAGES)
      .map((message) => ({ role: message.role, content: contextContent(message) }));

    this.chats.addMessage(ChatMessage.create(conversationId, 'user', question));
    const recorder = new AgentTurnRecorder();
    const request: ChatRequest = {
      conversationId,
      question,
      history,
      toolbox: createStatementToolbox(this.insights, accountId, locale),
      locale,
      recorder,
    };
    const { text, source, fallbackErrorType } = await this.answer(request);

    const reply = ChatMessage.create(conversationId, 'assistant', limitSentences(text, MAX_SENTENCES), source);
    this.chats.addMessage(reply);
    // Without the question text: it may contain personal data.
    this.analytics.track('statement_agent_question_asked', {
      accountId,
      source,
      turn: Math.floor(messagesBefore / 2) + 1,
    });
    this.telemetry.recordTurn({
      agentName: 'statement-chat',
      accountId,
      sessionId: conversationId,
      // A chat continues across turns: the SDK's idle timeout ends the session, not this turn.
      endsSession: false,
      source,
      latencyMs: elapsedMs(started),
      recorder,
      fallbackErrorType,
    });
    return reply;
  }

  /** "New conversation": the next question starts without context (the previous one is kept). */
  startNewConversation(accountId: string): void {
    this.insights.balance(accountId);
    this.chats.createConversation(accountId);
  }

  /** Tries the LLM with a deadline; on any failure, uses demo mode and says why. */
  private async answer(
    request: ChatRequest,
  ): Promise<{ text: string; source: 'llm' | 'mock'; fallbackErrorType: string | null }> {
    try {
      const text = await withTimeout((signal) => this.llm.reply({ ...request, signal }), this.timeoutMs);
      return { text, source: this.llm.source, fallbackErrorType: null };
    } catch (error) {
      const errorType = errorTypeOf(error);
      console.warn(`[agent] LLM unavailable in chat, using mock: ${errorType}`);
      const text = await this.fallback.reply(request);
      return { text, source: this.fallback.source, fallbackErrorType: errorType };
    }
  }
}
