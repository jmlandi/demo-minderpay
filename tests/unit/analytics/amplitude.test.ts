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
  EVENT_SCORE,
  EVENT_SESSION_END,
  EVENT_SPAN,
  EVENT_TOOL_CALL,
  EVENT_USER_MESSAGE,
  PROP_AGENT_DESCRIPTION,
  PROP_AGENT_VERSION,
  PROP_ENV,
  PROP_ERROR_TYPE,
  PROP_EVALUATION_SOURCE,
  PROP_INPUT_TOKENS,
  PROP_IS_ERROR,
  PROP_MESSAGE_ID,
  PROP_MODEL_NAME,
  PROP_OUTPUT_TOKENS,
  PROP_PROVIDER,
  PROP_SCORE_NAME,
  PROP_SCORE_VALUE,
  PROP_SESSION_ID,
  PROP_TARGET_ID,
  PROP_TARGET_TYPE,
  PROP_TOOL_INPUT,
  PROP_TOOL_OUTPUT,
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
    userText: 'Quanto tenho?',
    replyText: 'Seu saldo é R$ 10,00.',
    replyMessageId: 'reply-1',
    ...overrides,
  };
}

/** A turn where the model asked for a tool first and then wrote the answer: two model calls. */
function twoRoundRecorder(): AgentTurnRecorder {
  const recorder = new AgentTurnRecorder();
  const call = { provider: 'openai', model: 'gpt-5.4-nano', latencyMs: 5, inputTokens: 10, outputTokens: 4, errorType: null };
  recorder.recordModelCall(call);
  recorder.recordToolCall({ name: 'get_balance', latencyMs: 2, success: true, input: {}, output: { balance: 'R$ 10,00' } });
  recorder.recordModelCall(call);
  return recorder;
}

const fullAi = () => new MockAmplitudeAI(new AIConfig({ contentMode: ContentMode.FULL }));

/** The text of a message event ('' when it has none). */
function textOf(event: { event_properties?: Record<string, unknown> } | undefined): string {
  return (event?.event_properties?.['$llm_message'] as { text?: string } | undefined)?.text ?? '';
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

  it('records a user message for every turn, under the account; metadata_only drops its text', () => {
    const ai = new MockAmplitudeAI(new AIConfig({ contentMode: ContentMode.METADATA_ONLY }));
    new AmplitudeAgentTelemetry(ai).recordTurn(turn());

    const messages = ai.getEvents(EVENT_USER_MESSAGE);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ user_id: '11111111-1111-4111-8111-111111111111' });
    expect(JSON.stringify(ai.events)).not.toContain('Quanto tenho?');
    expect(JSON.stringify(ai.events)).not.toContain('Seu saldo');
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

describe('AmplitudeAgentTelemetry (transcripts)', () => {
  it('final AI message carries replyText and messageId', () => {
    const ai = fullAi();
    new AmplitudeAgentTelemetry(ai).recordTurn(turn({ recorder: twoRoundRecorder() }));

    const last = ai.getEvents(EVENT_AI_RESPONSE).at(-1);
    expect(textOf(last)).toBe('Seu saldo é R$ 10,00.');
    expect(last?.event_properties).toMatchObject({ [PROP_MESSAGE_ID]: 'reply-1' });
    expect(textOf(ai.getEvents(EVENT_USER_MESSAGE)[0])).toBe('Quanto tenho?');
  });

  it("tool-round messages are ''", () => {
    const ai = fullAi();
    new AmplitudeAgentTelemetry(ai).recordTurn(turn({ recorder: twoRoundRecorder() }));

    const [toolRound] = ai.getEvents(EVENT_AI_RESPONSE);
    expect(textOf(toolRound)).toBe('');
    expect(toolRound?.event_properties?.[PROP_MESSAGE_ID]).not.toBe('reply-1');
  });

  it('gives the reply to the last successful call when a later one failed to be recorded as success', () => {
    const recorder = twoRoundRecorder();
    recorder.recordModelCall({ provider: 'openai', model: 'gpt-5.4-nano', latencyMs: 1, inputTokens: 0, outputTokens: 0, errorType: 'APIError' });
    const ai = fullAi();
    new AmplitudeAgentTelemetry(ai).recordTurn(turn({ recorder }));

    expect(ai.getEvents(EVENT_AI_RESPONSE).map(textOf)).toEqual(['', 'Seu saldo é R$ 10,00.', '']);
  });

  it('mock turn sends a transcript, and keeps the template_answer span', () => {
    const ai = fullAi();
    new AmplitudeAgentTelemetry(ai).recordTurn(turn({ source: 'mock', recorder: new AgentTurnRecorder() }));

    const [reply] = ai.getEvents(EVENT_AI_RESPONSE);
    expect(textOf(reply)).toBe('Seu saldo é R$ 10,00.');
    expect(reply?.event_properties).toMatchObject({
      [PROP_MESSAGE_ID]: 'reply-1',
      [PROP_PROVIDER]: 'mock',
      [PROP_MODEL_NAME]: 'template',
    });
    expect(ai.getEvents(EVENT_SPAN)).toHaveLength(1);
  });

  it('after a fallback, only the template message carries the reply', () => {
    const ai = fullAi();
    new AmplitudeAgentTelemetry(ai).recordTurn(turn({ source: 'mock', fallbackErrorType: 'timeout', recorder: twoRoundRecorder() }));

    const replies = ai.getEvents(EVENT_AI_RESPONSE).filter((event) => textOf(event) !== '');
    expect(replies).toHaveLength(1);
    expect(replies[0]?.event_properties).toMatchObject({ [PROP_PROVIDER]: 'mock' });
  });

  it('sends tool input and output through the SDK content fields', () => {
    const ai = fullAi();
    new AmplitudeAgentTelemetry(ai).recordTurn(turn({ recorder: twoRoundRecorder() }));

    expect(ai.getEvents(EVENT_TOOL_CALL)[0]?.event_properties).toMatchObject({
      [PROP_TOOL_INPUT]: '{}',
      [PROP_TOOL_OUTPUT]: '{"balance":"R$ 10,00"}',
    });
  });

  it.each([
    ['statement-chat', 'statement-chat@1'],
    ['balance-summary', 'balance-summary@1'],
  ] as const)('describes the %s agent: environment, prompt version and a description', (agentName, version) => {
    const ai = fullAi();
    new AmplitudeAgentTelemetry(ai, 'production').recordTurn(turn({ agentName }));

    expect(ai.getEvents(EVENT_USER_MESSAGE)[0]?.event_properties).toMatchObject({
      [PROP_ENV]: 'production',
      [PROP_AGENT_VERSION]: version,
      [PROP_AGENT_DESCRIPTION]: expect.stringMatching(/^[A-Z].+\.$/),
    });
  });

  it('is "local" unless told otherwise', () => {
    const ai = fullAi();
    new AmplitudeAgentTelemetry(ai).recordTurn(turn());

    expect(ai.getEvents(EVENT_USER_MESSAGE)[0]?.event_properties).toMatchObject({ [PROP_ENV]: 'local' });
  });
});

describe('AmplitudeAgentTelemetry (feedback and session end)', () => {
  const feedback = { agentName: 'statement-chat', accountId: '11111111-1111-4111-8111-111111111111', sessionId: 'conv-1', messageId: 'reply-1' } as const;

  it.each([
    ['up', 1],
    ['down', 0],
  ] as const)('score called with targetId = messageId and value %s = %i', (value, score) => {
    const ai = fullAi();
    const flush = vi.spyOn(ai, 'flush');
    new AmplitudeAgentTelemetry(ai).recordFeedback({ ...feedback, value });

    const [event] = ai.getEvents(EVENT_SCORE);
    expect(event).toMatchObject({ user_id: feedback.accountId });
    expect(event?.event_properties).toMatchObject({
      [PROP_SCORE_NAME]: 'user-feedback',
      [PROP_SCORE_VALUE]: score,
      [PROP_TARGET_ID]: 'reply-1',
      [PROP_TARGET_TYPE]: 'message',
      [PROP_EVALUATION_SOURCE]: 'user',
      [PROP_SESSION_ID]: 'conv-1',
    });
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('ends a session on request and sends it right away', () => {
    const ai = fullAi();
    const flush = vi.spyOn(ai, 'flush');
    new AmplitudeAgentTelemetry(ai).endSession('statement-chat', feedback.accountId, 'conv-1');

    const [end] = ai.getEvents(EVENT_SESSION_END);
    expect(end).toMatchObject({ user_id: feedback.accountId });
    expect(end?.event_properties).toMatchObject({ [PROP_SESSION_ID]: 'conv-1' });
    expect(flush).toHaveBeenCalledTimes(1);
  });
});
