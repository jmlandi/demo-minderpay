/**
 * What it is: contract and data shape for the telemetry of one agent turn (model calls, tool calls, fallback).
 * Why it exists: the agents collect what happened while answering and hand it over at the end. Where it goes
 *   (Amplitude, dry run, nowhere) is decided in analyticsWiring.ts. It is kept apart from IAnalyticsTracker,
 *   which records product events (pix_sent...), so that event list does not change.
 * Used by: BalanceSummaryAgent and StatementChatAgent (create the recorder, send feedback and session ends), the routed
 *   clients (note the attempt), and the Claude and OpenAI tool loops (fill the recorder); implemented by
 *   AmplitudeAgentTelemetry, NoopAgentTelemetry and WorkspaceAnalytics.
 */
import type { MessageFeedback } from '../domain/entities/ChatMessage.ts';

/** Agent name in analytics. */
export type AgentName = 'balance-summary' | 'statement-chat';

/** Takes personal data out of a value before telemetry may see it. */
export type ContentCleaner = (value: unknown) => unknown;

export interface ModelCallRecord {
  provider: string;
  model: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  /** Error type (e.g., "APIError") when the call failed; null when it worked. */
  errorType: string | null;
}

export interface ToolCallRecord {
  name: string;
  latencyMs: number;
  success: boolean;
  /** What the tool was asked. Sent only in full content mode. */
  input?: unknown;
  /** What the tool answered (absent when it failed). Sent only in full content mode. */
  output?: unknown;
}

/** Collects what happened during one turn. The agent creates it; the routed client and the tool loops fill it. */
export class AgentTurnRecorder {
  readonly modelCalls: ModelCallRecord[] = [];
  readonly toolCalls: ToolCallRecord[] = [];
  /**
   * Provider and model the turn was sent to. Set before the call, so a fallback that happens before the model
   * reports anything (a deadline, for example) is still labelled with the right provider.
   */
  attempt: { provider: string; model: string } | null = null;

  /** `clean` runs on every tool input and output as it is recorded. */
  constructor(private readonly clean: ContentCleaner = (value) => value) {}

  /** Notes which provider and model this turn is sent to. */
  noteAttempt(provider: string, model: string): void {
    this.attempt = { provider, model };
  }

  /** Notes one call to the model. */
  recordModelCall(call: ModelCallRecord): void {
    this.modelCalls.push(call);
  }

  /** Notes one tool the model asked for. */
  recordToolCall(call: ToolCallRecord): void {
    this.toolCalls.push({ ...call, input: this.clean(call.input), output: this.clean(call.output) });
  }
}

export interface AgentTurn {
  agentName: AgentName;
  /** The account: becomes the analytics user id. */
  accountId: string;
  /**
   * The user's question ('' when there is none), with counterparty names and descriptions already taken out.
   * Text goes only to the AI SDK, which drops it in metadata_only; never to logs, the live feed or product events.
   */
  userText: string;
  /** The final answer, cleaned the same way and under the same rule as userText. */
  replyText: string;
  /** Id of the answer: feedback on it points here. Chat: the stored message id. */
  replyMessageId: string;
  /** Groups the calls of one conversation. Chat: the conversation id. Summary: a new id per request. */
  sessionId: string;
  /** true when this turn is the whole session (a summary): the session is ended right after it. Chat: false, the idle timeout ends it. */
  endsSession: boolean;
  /** Who wrote the final text. */
  source: 'llm' | 'mock';
  /** Total time of the turn, in ms. */
  latencyMs: number;
  /** Model and tool calls made while answering (empty in demo mode). */
  recorder: AgentTurnRecorder;
  /** Error type when the LLM failed and the template answered; null otherwise. */
  fallbackErrorType: string | null;
}

/** A thumbs up or down on one answer. */
export interface AgentFeedback {
  agentName: AgentName;
  accountId: string;
  sessionId: string;
  /** The same id the answer was recorded with (AgentTurn.replyMessageId). */
  messageId: string;
  value: MessageFeedback;
}

/** Receives the telemetry of the agents. No method may throw or make the reply wait. */
export interface IAgentTelemetry {
  /** Records the turn. */
  recordTurn(turn: AgentTurn): void;
  /** Records the user's vote on an answer. */
  recordFeedback(feedback: AgentFeedback): void;
  /** Says a session is over, so it can be analysed without waiting for the idle timeout. */
  endSession(agentName: AgentName, accountId: string, sessionId: string): void;
}

/** Telemetry switched off: used by tests and by any caller that doesn't need it. */
export class NoopAgentTelemetry implements IAgentTelemetry {
  recordTurn(): void {}
  recordFeedback(): void {}
  endSession(): void {}
}

/** Milliseconds since `start` (from performance.now()), rounded. */
export function elapsedMs(start: number): number {
  return Math.round(performance.now() - start);
}

/** A short error label with no message text (which could echo user data). */
export function errorTypeOf(error: unknown): string {
  if (!(error instanceof Error)) return 'error';
  // withTimeout rejects with a plain Error whose message starts with "Timed out".
  if (error.message.startsWith('Timed out')) return 'timeout';
  return error.name;
}
