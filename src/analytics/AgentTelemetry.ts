/**
 * What it is: contract and data shape for the telemetry of one agent turn (model calls, tool calls, fallback).
 * Why it exists: the agents collect what happened while answering and hand it over at the end. Where it goes
 *   (Amplitude, dry run, nowhere) is decided in analyticsWiring.ts. It is kept apart from IAnalyticsTracker,
 *   which records product events (pix_sent...), so that event list does not change.
 * Used by: BalanceSummaryAgent and StatementChatAgent (create the recorder), the routed clients (note the attempt),
 *   and the Claude and OpenAI tool loops (fill the recorder); implemented by AmplitudeAgentTelemetry and NoopAgentTelemetry.
 */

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
    this.toolCalls.push(call);
  }
}

export interface AgentTurn {
  /** Agent name in analytics. */
  agentName: 'balance-summary' | 'statement-chat';
  /** The account: becomes the analytics user id. Never the question text. */
  accountId: string;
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

/** Receives the telemetry of each agent turn. */
export interface IAgentTelemetry {
  /** Records the turn. Must not throw and must not make the reply wait. */
  recordTurn(turn: AgentTurn): void;
}

/** Telemetry switched off: used by tests and by any caller that doesn't need it. */
export class NoopAgentTelemetry implements IAgentTelemetry {
  recordTurn(): void {}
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
