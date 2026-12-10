/**
 * What it is: tests of the turn number of the statement agent, the telemetry it sends, and what the Claude tool loop records.
 * Why it exists: the turn number used to stop at 6 (history was capped at 10 messages), and the telemetry must
 *   report model calls, tool calls and fallbacks without touching the product events.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { type AgentTurn, type IAgentTelemetry, AgentTurnRecorder } from '../../../src/analytics/AgentTelemetry.ts';
import type { IChatLlmClient } from '../../../src/agents/IChatLlmClient.ts';
import { MockChatLlmClient } from '../../../src/agents/MockChatLlmClient.ts';
import { runToolLoop } from '../../../src/agents/anthropicToolLoop.ts';
import { StatementChatAgent } from '../../../src/agents/StatementChatAgent.ts';
import { InMemoryChatRepository } from '../../fakes/InMemoryChatRepository.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

class RecordingTelemetry implements IAgentTelemetry {
  readonly turns: AgentTurn[] = [];
  recordTurn(turn: AgentTurn): void {
    this.turns.push(turn);
  }
}

function setupStatementAgent(llm: IChatLlmClient = new MockChatLlmClient(), timeoutMs?: number) {
  const world = createFakeWorld();
  const chats = new InMemoryChatRepository();
  const telemetry = new RecordingTelemetry();
  const agent = new StatementChatAgent(
    world.services.insights,
    chats,
    llm,
    new MockChatLlmClient(),
    world.tracker,
    timeoutMs,
    telemetry,
  );
  return { ...world, chats, agent, telemetry, accountId: world.personAccount.id };
}

describe('StatementChatAgent turn numbering', () => {
  it('keeps counting past the 10-message context cap (7th question is turn 7)', async () => {
    const { agent, accountId, tracker } = setupStatementAgent();
    for (let i = 0; i < 7; i += 1) {
      await agent.ask(accountId, `question ${i + 1}`);
    }
    const turns = tracker.events
      .filter((entry) => entry.event === 'statement_agent_question_asked')
      .map((entry) => entry.properties.turn);
    expect(turns).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('StatementChatAgent telemetry', () => {
  it('reports each turn with the conversation as session, and no product event change', async () => {
    const { agent, accountId, telemetry, tracker } = setupStatementAgent();
    await agent.ask(accountId, 'Quanto gastei com transporte?');

    expect(telemetry.turns).toHaveLength(1);
    const [turn] = telemetry.turns;
    expect(turn?.agentName).toBe('statement-chat');
    expect(turn?.accountId).toBe(accountId);
    expect(turn?.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(turn?.source).toBe('mock');
    expect(turn?.fallbackErrorType).toBeNull();
    // Product event is still the same single event, without the question text.
    expect(tracker.events).toHaveLength(1);
    expect(tracker.events[0]?.properties).not.toHaveProperty('question');
  });

  it('records the fallback and its error type when the LLM fails', async () => {
    const failing: IChatLlmClient = {
      source: 'llm',
      reply: async () => {
        throw new TypeError('boom');
      },
    };
    const { agent, accountId, telemetry } = setupStatementAgent(failing);
    const reply = await agent.ask(accountId, 'Quanto gastei com transporte?');

    expect(reply.source).toBe('mock');
    expect(telemetry.turns[0]?.fallbackErrorType).toBe('TypeError');
  });

  it('labels a deadline as "timeout" in the fallback', async () => {
    const hangs: IChatLlmClient = { source: 'llm', reply: () => new Promise<string>(() => {}) };
    const { agent, accountId, telemetry } = setupStatementAgent(hangs, 10);
    await agent.ask(accountId, 'Quanto gastei com transporte?');

    expect(telemetry.turns[0]?.fallbackErrorType).toBe('timeout');
  });
});

/** Builds a fake Anthropic client that returns the given responses in order. */
function fakeClient(responses: unknown[]) {
  let calls = 0;
  const client = {
    messages: {
      create: async () => {
        const next = responses[calls];
        calls += 1;
        if (next instanceof Error) throw next;
        return next;
      },
    },
  };
  return client as unknown as Anthropic;
}

describe('runToolLoop recording', () => {
  it('records each model call (tokens) and each tool call (success)', async () => {
    const client = fakeClient([
      {
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 't1', name: 'get_balance', input: {} }],
        usage: { input_tokens: 412, output_tokens: 37 },
      },
      {
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'Seu saldo é R$ 10,00.' }],
        usage: { input_tokens: 500, output_tokens: 20 },
      },
    ]);
    const recorder = new AgentTurnRecorder();
    const text = await runToolLoop({
      client,
      model: 'claude-haiku-5-5',
      system: 'sys',
      tools: [],
      messages: [{ role: 'user', content: 'oi' }],
      runTool: () => ({ balanceCents: 1000 }),
      recorder,
    });

    expect(text).toBe('Seu saldo é R$ 10,00.');
    expect(recorder.modelCalls.map((call) => [call.inputTokens, call.outputTokens, call.errorType])).toEqual([
      [412, 37, null],
      [500, 20, null],
    ]);
    expect(recorder.toolCalls).toEqual([expect.objectContaining({ name: 'get_balance', success: true })]);
  });

  it('records a failed model call with its error type, then rethrows', async () => {
    const rateLimited = Object.assign(new Error('rate limited'), { name: 'RateLimitError' });
    const recorder = new AgentTurnRecorder();
    await expect(
      runToolLoop({
        client: fakeClient([rateLimited]),
        model: 'claude-haiku-5-5',
        system: 'sys',
        tools: [],
        messages: [{ role: 'user', content: 'oi' }],
        runTool: () => ({}),
        recorder,
      }),
    ).rejects.toThrow('rate limited');

    expect(recorder.modelCalls).toEqual([
      expect.objectContaining({ errorType: 'RateLimitError', inputTokens: 0, outputTokens: 0 }),
    ]);
  });

  it('records a tool that throws as an unsuccessful tool call', async () => {
    const client = fakeClient([
      {
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 't1', name: 'get_statement', input: {} }],
        usage: { input_tokens: 1, output_tokens: 1 },
      },
      {
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'Não consegui consultar.' }],
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    ]);
    const recorder = new AgentTurnRecorder();
    await runToolLoop({
      client,
      model: 'claude-haiku-5-5',
      system: 'sys',
      tools: [],
      messages: [{ role: 'user', content: 'oi' }],
      runTool: () => {
        throw new Error('unknown tool');
      },
      recorder,
    });

    expect(recorder.toolCalls).toEqual([expect.objectContaining({ name: 'get_statement', success: false })]);
  });
});
