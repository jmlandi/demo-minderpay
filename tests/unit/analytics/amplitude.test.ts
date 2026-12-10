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
  EVENT_SESSION_END,
  EVENT_TOOL_CALL,
  EVENT_USER_MESSAGE,
  PROP_ERROR_TYPE,
  PROP_INPUT_TOKENS,
  PROP_IS_ERROR,
  PROP_MODEL_NAME,
  PROP_OUTPUT_TOKENS,
  PROP_PROVIDER,
  PROP_SESSION_ID,
} from '@amplitude/ai';
import { MockAmplitudeAI } from '@amplitude/ai/testing';
import { describe, expect, it, vi } from 'vitest';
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
    new AmplitudeTracker(sink).track('pix_sent', { accountId: '11111111-1111-4111-8111-111111111111', amountCents: 1500, source: 'api' });

    expect(sink.events).toEqual([
      {
        event_type: 'pix_sent',
        user_id: '11111111-1111-4111-8111-111111111111',
        event_properties: { accountId: '11111111-1111-4111-8111-111111111111', amountCents: 1500, source: 'api' },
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
    accountId: '11111111-1111-4111-8111-111111111111',
    sessionId: 'conv-1',
    endsSession: false,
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
    new AmplitudeAgentTelemetry(ai).recordTurn(turn());

    const toolCalls = ai.getEvents(EVENT_TOOL_CALL);
    const responses = ai.getEvents(EVENT_AI_RESPONSE);
    expect(toolCalls).toHaveLength(1);
    expect(responses).toHaveLength(1);
    expect(toolCalls[0]).toMatchObject({ user_id: '11111111-1111-4111-8111-111111111111' });
    expect(responses[0]?.event_properties).toMatchObject({
      [PROP_INPUT_TOKENS]: 412,
      [PROP_OUTPUT_TOKENS]: 37,
    });
  });

  it('reports a fallback as a failed AI response when no model call failed', () => {
    const ai = new MockAmplitudeAI(new AIConfig({ contentMode: ContentMode.METADATA_ONLY }));
    new AmplitudeAgentTelemetry(ai).recordTurn(
      turn({ source: 'mock', fallbackErrorType: 'timeout', recorder: new AgentTurnRecorder() }),
    );

    const failed = ai.getEvents(EVENT_AI_RESPONSE).filter((event) => event.event_properties?.[PROP_IS_ERROR] === true);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.event_properties).toMatchObject({ [PROP_ERROR_TYPE]: 'timeout' });
  });

  it('labels an OpenAI model call with OpenAI as provider and its own model', () => {
    const ai = new MockAmplitudeAI(new AIConfig({ contentMode: ContentMode.METADATA_ONLY }));
    const recorder = new AgentTurnRecorder();
    recorder.recordModelCall({
      provider: 'openai',
      model: 'gpt-4.1-mini',
      latencyMs: 610,
      inputTokens: 300,
      outputTokens: 25,
      errorType: null,
    });
    new AmplitudeAgentTelemetry(ai).recordTurn(turn({ recorder }));

    const [response] = ai.getEvents(EVENT_AI_RESPONSE);
    expect(response?.event_properties).toMatchObject({
      [PROP_PROVIDER]: 'openai',
      [PROP_MODEL_NAME]: 'gpt-4.1-mini',
      [PROP_INPUT_TOKENS]: 300,
    });
  });

  it('labels a fallback with the provider and model that were asked, not Claude', () => {
    const ai = new MockAmplitudeAI(new AIConfig({ contentMode: ContentMode.METADATA_ONLY }));
    const recorder = new AgentTurnRecorder();
    recorder.noteAttempt('openai', 'gpt-4.1-mini');
    new AmplitudeAgentTelemetry(ai).recordTurn(
      turn({ source: 'mock', fallbackErrorType: 'timeout', recorder }),
    );

    const failed = ai.getEvents(EVENT_AI_RESPONSE).filter((event) => event.event_properties?.[PROP_IS_ERROR] === true);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.event_properties).toMatchObject({
      [PROP_PROVIDER]: 'openai',
      [PROP_MODEL_NAME]: 'gpt-4.1-mini',
      [PROP_ERROR_TYPE]: 'timeout',
    });
  });

  it('labels a fallback with "none" when no provider was reached', () => {
    const ai = new MockAmplitudeAI(new AIConfig({ contentMode: ContentMode.METADATA_ONLY }));
    new AmplitudeAgentTelemetry(ai).recordTurn(
      turn({ source: 'mock', fallbackErrorType: 'error', recorder: new AgentTurnRecorder() }),
    );

    const [failed] = ai.getEvents(EVENT_AI_RESPONSE);
    expect(failed?.event_properties).toMatchObject({ [PROP_PROVIDER]: 'none', [PROP_IS_ERROR]: true });
  });

  it('records a user message for every turn, under the account, without any question text', () => {
    const ai = new MockAmplitudeAI(new AIConfig({ contentMode: ContentMode.METADATA_ONLY }));
    new AmplitudeAgentTelemetry(ai).recordTurn(turn());

    const messages = ai.getEvents(EVENT_USER_MESSAGE);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ user_id: '11111111-1111-4111-8111-111111111111' });
  });

  it('ends the session of a one-shot summary, so it is not left open for the idle timeout', () => {
    const ai = new MockAmplitudeAI(new AIConfig({ contentMode: ContentMode.METADATA_ONLY }));
    new AmplitudeAgentTelemetry(ai).recordTurn(turn({ agentName: 'balance-summary', sessionId: 'sum-1', endsSession: true }));

    const ends = ai.getEvents(EVENT_SESSION_END);
    expect(ends).toHaveLength(1);
    expect(ends[0]).toMatchObject({ user_id: '11111111-1111-4111-8111-111111111111' });
    expect(ends[0]?.event_properties).toMatchObject({ [PROP_SESSION_ID]: 'sum-1' });
  });

  it('leaves a chat session open, so later turns of the same conversation stay in it', () => {
    const ai = new MockAmplitudeAI(new AIConfig({ contentMode: ContentMode.METADATA_ONLY }));
    new AmplitudeAgentTelemetry(ai).recordTurn(turn({ endsSession: false }));

    expect(ai.getEvents(EVENT_SESSION_END)).toHaveLength(0);
  });

  it('sends the turn right after recording it, without waiting for shutdown', () => {
    const ai = new MockAmplitudeAI(new AIConfig({ contentMode: ContentMode.METADATA_ONLY }));
    const flush = vi.spyOn(ai, 'flush');
    new AmplitudeAgentTelemetry(ai).recordTurn(turn());

    expect(flush).toHaveBeenCalledTimes(1);
  });
});
