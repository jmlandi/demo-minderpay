/**
 * What it is: sends each agent turn, vote and session end to Amplitude Agent Analytics (the `[Agent]` events)
 *   through @amplitude/ai.
 * Why it exists: Amplitude's SDK groups a conversation into a session and records each tool call and each model
 *   call (tokens, latency, cost). The app already collects those numbers; this file only hands them over.
 *   The text is handed over too, and analyticsWiring.ts decides if it leaves the app: only when sending for real,
 *   with personal data redacted. In dry run the SDK drops it (metadata_only).
 * Used by: analyticsWiring.ts (IAgentTelemetry, used by the container).
 */
import type { AmplitudeAI, Session } from '@amplitude/ai';
import { BALANCE_SUMMARY_PROMPT_VERSION, STATEMENT_CHAT_PROMPT_VERSION } from '../agents/prompts/versions.ts';
import type { AgentFeedback, AgentName, AgentTurn, IAgentTelemetry } from './AgentTelemetry.ts';
import type { ProductSessions } from './ProductSessions.ts';

/** Where the app runs, as shown in Agent Analytics. */
export type AgentEnvironment = 'production' | 'local';

/** The score name Amplitude shows for the thumbs. */
const FEEDBACK_SCORE = 'user-feedback';

const AGENT_PROFILES: Record<AgentName, { agentVersion: string; description: string }> = {
  'statement-chat': {
    agentVersion: STATEMENT_CHAT_PROMPT_VERSION,
    description: 'Answers questions about the account statement in a chat.',
  },
  'balance-summary': {
    agentVersion: BALANCE_SUMMARY_PROMPT_VERSION,
    description: 'Writes a short summary of the account balance and movements.',
  },
};

export class AmplitudeAgentTelemetry implements IAgentTelemetry {
  constructor(
    private readonly ai: AmplitudeAI,
    private readonly environment: AgentEnvironment = 'local',
    private readonly sessions?: ProductSessions,
  ) {}

  /**
   * Fire-and-forget: the reply doesn't wait for the network. runSync records the events synchronously (so the
   * order and the content are fixed at once); the flush then sends them now. runSync does not flush by itself,
   * so without the flush the events would wait for the SDK's timer or for shutdown.
   */
  recordTurn(turn: AgentTurn): void {
    const agent = this.agentFor(turn.agentName, turn.accountId);
    agent.session({ sessionId: turn.sessionId }).runSync((session) => {
      session.trackUserMessage(turn.userText);
      trackToolCalls(session, turn);
      trackModelCalls(session, turn);
      trackUnrecordedFailure(session, turn);
      trackTemplateAnswer(session, turn);
    });
    // A one-shot session (a summary) ends with its only turn. A chat session ends on "new conversation"
    // (endSession) or on the SDK's idle timeout.
    if (turn.endsSession) {
      agent.trackSessionEnd({ sessionId: turn.sessionId });
    }
    this.send();
  }

  /** The vote becomes a score on that one message. */
  recordFeedback(feedback: AgentFeedback): void {
    this.agentFor(feedback.agentName, feedback.accountId)
      .session({ sessionId: feedback.sessionId })
      .runSync((session) => {
        session.score(FEEDBACK_SCORE, feedback.value === 'up' ? 1 : 0, feedback.messageId, {
          targetType: 'message',
          source: 'user',
        });
      });
    this.send();
  }

  endSession(agentName: AgentName, accountId: string, sessionId: string): void {
    this.agentFor(agentName, accountId).trackSessionEnd({ sessionId });
    this.send();
  }

  /**
   * With `sessions`, every event of the agent carries the account's product session as the top-level `session_id`
   * (browserSessionId, as text). No deviceId is given on purpose: with both, the SDK would add a made-up
   * "[Amplitude] Session Replay ID". The agent conversation (`[Agent] Session ID`) stays inside that product session.
   */
  private agentFor(agentName: AgentName, accountId: string) {
    return this.ai.agent(agentName, {
      userId: accountId,
      env: this.environment,
      ...(this.sessions ? { browserSessionId: String(this.sessions.touch(accountId)) } : {}),
      ...AGENT_PROFILES[agentName],
    });
  }

  /** Sends the events now. The return value is the SDK's flush handle; nobody waits for it. */
  private send(): void {
    void this.ai.flush();
  }
}

function trackToolCalls(session: Session, turn: AgentTurn): void {
  for (const call of turn.recorder.toolCalls) {
    session.trackToolCall(call.name, call.latencyMs, call.success, { input: call.input, output: call.output });
  }
}

/** One message per model call. Only the final answer has text; the rounds that asked for tools have none. */
function trackModelCalls(session: Session, turn: AgentTurn): void {
  const answerIndex = finalAnswerIndex(turn);
  turn.recorder.modelCalls.forEach((call, index) => {
    const isAnswer = index === answerIndex;
    session.trackAiMessage(isAnswer ? turn.replyText : '', call.model, call.provider, call.latencyMs, {
      ...(isAnswer ? { messageId: turn.replyMessageId } : {}),
      inputTokens: call.inputTokens,
      outputTokens: call.outputTokens,
      isError: call.errorType !== null,
      errorType: call.errorType,
    });
  });
}

/** Position of the model call that wrote the answer: the last one that worked. -1 when the template answered. */
function finalAnswerIndex(turn: AgentTurn): number {
  if (turn.source !== 'llm') return -1;
  return turn.recorder.modelCalls.findLastIndex((call) => call.errorType === null);
}

/**
 * Some failures happen outside a model call (no provider, a deadline between calls), so none is recorded as failed:
 * note it, labelled with the provider and model the turn was sent to ("none" if no provider was reached).
 */
function trackUnrecordedFailure(session: Session, turn: AgentTurn): void {
  const failedCallRecorded = turn.recorder.modelCalls.some((call) => call.errorType !== null);
  if (!turn.fallbackErrorType || failedCallRecorded) return;
  const attempt = turn.recorder.attempt ?? { provider: 'none', model: '' };
  session.trackAiMessage('', attempt.model, attempt.provider, turn.latencyMs, {
    isError: true,
    errorType: turn.fallbackErrorType,
  });
}

/**
 * A template answer is not a model call: the span says so. The message (provider "mock") gives the session a
 * transcript and something a vote can point at.
 */
function trackTemplateAnswer(session: Session, turn: AgentTurn): void {
  if (turn.source !== 'mock') return;
  session.trackAiMessage(turn.replyText, 'template', 'mock', turn.latencyMs, { messageId: turn.replyMessageId });
  session.trackSpan('template_answer', turn.latencyMs);
}
