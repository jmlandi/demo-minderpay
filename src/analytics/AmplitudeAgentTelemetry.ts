/**
 * What it is: sends each agent turn to Amplitude Agent Analytics (the `[Agent]` events) through @amplitude/ai.
 * Why it exists: Amplitude's SDK groups a conversation into a session and records each tool call and each model
 *   call (tokens, latency, cost). The app already collects those numbers; this file only hands them over.
 *   Content mode is `metadata_only` (set in analyticsWiring.ts), so no message text leaves the app.
 * Used by: analyticsWiring.ts (IAgentTelemetry, used by the container).
 */
import type { AmplitudeAI } from '@amplitude/ai';
import { type AgentTurn, type IAgentTelemetry } from './AgentTelemetry.ts';

export class AmplitudeAgentTelemetry implements IAgentTelemetry {
  constructor(
    private readonly ai: AmplitudeAI,
    /** Provider and model of Claude, used to report a call that failed before the template answered. */
    private readonly llmProvider: string,
    private readonly llmModel: string,
  ) {}

  /** Fire-and-forget (runSync): the reply doesn't wait for the network. */
  recordTurn(turn: AgentTurn): void {
    const session = this.ai.agent(turn.agentName, { userId: turn.accountId }).session({
      sessionId: turn.sessionId,
    });
    session.runSync((s) => {
      for (const call of turn.recorder.toolCalls) {
        s.trackToolCall(call.name, call.latencyMs, call.success);
      }
      for (const call of turn.recorder.modelCalls) {
        s.trackAiMessage('', call.model, call.provider, call.latencyMs, {
          inputTokens: call.inputTokens,
          outputTokens: call.outputTokens,
          isError: call.errorType !== null,
          errorType: call.errorType,
        });
      }
      // A timeout fires outside the tool loop, so no failed model call was recorded: note the failure here.
      const failedCallRecorded = turn.recorder.modelCalls.some((call) => call.errorType !== null);
      if (turn.fallbackErrorType && !failedCallRecorded) {
        s.trackAiMessage('', this.llmModel, this.llmProvider, turn.latencyMs, {
          isError: true,
          errorType: turn.fallbackErrorType,
        });
      }
      // A template answer is not a model call: record it as a span so the dashboards don't count it as AI.
      if (turn.source === 'mock') {
        s.trackSpan('template_answer', turn.latencyMs);
      }
    });
  }
}
