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
  constructor(private readonly ai: AmplitudeAI) {}

  /**
   * Fire-and-forget: the reply doesn't wait for the network. runSync records the events synchronously (so the
   * order and the content are fixed at once); the flush then sends them now. runSync does not flush by itself,
   * so without the flush the events would wait for the SDK's timer or for shutdown.
   */
  recordTurn(turn: AgentTurn): void {
    const agent = this.ai.agent(turn.agentName, { userId: turn.accountId });
    const session = agent.session({ sessionId: turn.sessionId });
    session.runSync((s) => {
      // The question text is not sent (metadata_only); the event only marks that a user turn happened.
      s.trackUserMessage('');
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
      // Some failures happen outside a model call (no provider, a deadline between calls), so none is recorded
      // as failed: note the failure here, labelled with the provider and model the turn was sent to ("none" if no provider was reached).
      const failedCallRecorded = turn.recorder.modelCalls.some((call) => call.errorType !== null);
      if (turn.fallbackErrorType && !failedCallRecorded) {
        const attempt = turn.recorder.attempt ?? { provider: 'none', model: '' };
        s.trackAiMessage('', attempt.model, attempt.provider, turn.latencyMs, {
          isError: true,
          errorType: turn.fallbackErrorType,
        });
      }
      // A template answer is not a model call: record it as a span so the dashboards don't count it as AI.
      if (turn.source === 'mock') {
        s.trackSpan('template_answer', turn.latencyMs);
      }
    });
    // A one-shot session (a summary) ends with its only turn. A chat session ends on the SDK's idle timeout.
    if (turn.endsSession) {
      agent.trackSessionEnd({ sessionId: turn.sessionId });
    }
    // Send the events now. The return value is the SDK's flush handle; the reply does not wait for it.
    void this.ai.flush();
  }
}
