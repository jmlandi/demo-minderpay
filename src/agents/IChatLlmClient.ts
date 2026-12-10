/**
 * What it is: contract for whoever answers questions about the statement — Claude, OpenAI or demo mode.
 * Why it exists: StatementChatAgent doesn't know which one it uses; the mock is the backup when the LLM fails.
 * Used by: StatementChatAgent; implemented by RoutedChatLlmClient (Claude or OpenAI), AnthropicChatLlmClient,
 *   OpenAiChatLlmClient and MockChatLlmClient.
 */
import type { AgentTurnRecorder } from '../analytics/AgentTelemetry.ts';
import type { ChatRole } from '../domain/entities/ChatMessage.ts';
import type { Locale } from '../i18n/locales.ts';
import type { StatementToolbox } from './statementTools.ts';

export interface ChatTurn {
  role: ChatRole;
  content: string;
}

export interface ChatRequest {
  /** Conversation the question belongs to; the routed client keeps its provider for the whole conversation. */
  conversationId: string;
  /** Current question. */
  question: string;
  /** Previous messages of the conversation (context), in chronological order. */
  history: ChatTurn[];
  /** Read access to the statement, already bound to the session's account. */
  toolbox: StatementToolbox;
  /** Answer language (the screen's; the API uses Portuguese). */
  locale: Locale;
  /** Optional: where the LLM client notes its model and tool calls for telemetry. */
  recorder?: AgentTurnRecorder;
  /** Aborted when the agent's deadline passes: the LLM client must stop calling the model. */
  signal?: AbortSignal;
}

export interface IChatLlmClient {
  readonly source: 'llm' | 'mock';
  /** Returns the answer as text. May throw: the agent handles the fallback. */
  reply(request: ChatRequest): Promise<string>;
}
