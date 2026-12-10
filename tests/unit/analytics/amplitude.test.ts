/**
 * What it is: tests of the Amplitude adapters — product events (AmplitudeTracker) and agent telemetry
 *   (AmplitudeAgentTelemetry) — using fakes, so nothing is sent over the network.
 * Why it exists: checks that the account id becomes the user id, that the agent events carry the
 *   tool calls and model calls, and that errors are reported without message text.
 */
import {
  AIConfig,
  ContentMode,
  EVENT_AI_RESPONSE,
  EVENT_TOOL_CALL,
  PROP_ERROR_TYPE,
  PROP_INPUT_TOKENS,
  PROP_IS_ERROR,
  PROP_OUTPUT_TOKENS,
} from '@amplitude/ai';
import { MockAmplitudeAI } from '@amplitude/ai/testing';
import { describe, expect, it } from 'vitest';
import { AmplitudeAgentTelemetry } from '../../../src/analytics/AmplitudeAgentTelemetry.ts';
import { type AgentTurn, AgentTurnRecorder } from '../../../src/analytics/AgentTelemetry.ts';
import { type AmplitudeEventSink, AmplitudeTracker } from '../../../src/analytics/AmplitudeTracker.ts';

class RecordingSink implements AmplitudeEventSink {
  readonly events: Record<string, unknown>[] = [];
  track(event: Record<string, unknown>): void {
    this.events.push(event);
  }
}

describe('AmplitudeTracker (product events)', () => {
  it('uses the account id as user id and keeps the properties', () => {
    const sink = new RecordingSink();
    new AmplitudeTracker(sink).track('pix_sent', { accountId: 'acct-1', amountCents: 1500, source: 'api' });

    expect(sink.events).toEqual([
      {
        event_type: 'pix_sent',
        user_id: 'acct-1',
        event_properties: { accountId: 'acct-1', amountCents: 1500, source: 'api' },
      },
    ]);
  });

  it('groups events with no account under the server device', () => {
    const sink = new RecordingSink();
    new AmplitudeTracker(sink).track('agent_summary_requested', { period: '7d' });

    expect(sink.events[0]).toMatchObject({ event_type: 'agent_summary_requested', device_id: 'minders-pay-server' });
    expect(sink.events[0]).not.toHaveProperty('user_id');
  });
});

function turn(overrides: Partial<AgentTurn> = {}): AgentTurn {
  const recorder = new AgentTurnRecorder();
  recorder.recordModelCall({
    provider: 'anthropic',
    model: 'claude-haiku-5-5',
    latencyMs: 840,
    inputTokens: 412,
    outputTokens: 37,
    errorType: null,
  });
  recorder.recordToolCall({ name: 'get_balance', latencyMs: 12, success: true });
  return {
    agentName: 'statement-chat',
    accountId: 'acct-1',
    sessionId: 'conv-1',
    source: 'llm',
    latencyMs: 900,
    recorder,
    fallbackErrorType: null,
    ...overrides,
  };
}

describe('AmplitudeAgentTelemetry (agent events)', () => {
  it('sends a tool call and an AI response with tokens, under the account and session', () => {
    const ai = new MockAmplitudeAI(new AIConfig({ contentMode: ContentMode.METADATA_ONLY }));
    new AmplitudeAgentTelemetry(ai, 'anthropic', 'claude-haiku-5-5').recordTurn(turn());

    const toolCalls = ai.getEvents(EVENT_TOOL_CALL);
    const responses = ai.getEvents(EVENT_AI_RESPONSE);
    expect(toolCalls).toHaveLength(1);
    expect(responses).toHaveLength(1);
    expect(toolCalls[0]).toMatchObject({ user_id: 'acct-1' });
    expect(responses[0]?.event_properties).toMatchObject({
      [PROP_INPUT_TOKENS]: 412,
      [PROP_OUTPUT_TOKENS]: 37,
    });
  });

  it('reports a fallback as a failed AI response when no model call failed', () => {
    const ai = new MockAmplitudeAI(new AIConfig({ contentMode: ContentMode.METADATA_ONLY }));
    new AmplitudeAgentTelemetry(ai, 'anthropic', 'claude-haiku-5-5').recordTurn(
      turn({ source: 'mock', fallbackErrorType: 'timeout', recorder: new AgentTurnRecorder() }),
    );

    const failed = ai.getEvents(EVENT_AI_RESPONSE).filter((event) => event.event_properties?.[PROP_IS_ERROR] === true);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.event_properties).toMatchObject({ [PROP_ERROR_TYPE]: 'timeout' });
  });
});
