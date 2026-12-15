/**
 * What it is: tests of the turn number of the statement agent, the telemetry it sends (text, votes, session ends),
 *   and what the Claude tool loop records.
 * Why it exists: the turn number used to stop at 6 (history was capped at 10 messages), and the telemetry must
 *   report model calls, tool calls and fallbacks without touching the product events.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import {
  type AgentFeedback,
  type AgentName,
  type AgentTurn,
  type IAgentTelemetry,
  AgentTurnRecorder,
} from '../../../src/analytics/AgentTelemetry.ts';
import { BalanceSummaryAgent } from '../../../src/agents/BalanceSummaryAgent.ts';
import { MockLlmClient } from '../../../src/agents/MockLlmClient.ts';
import type { IChatLlmClient } from '../../../src/agents/IChatLlmClient.ts';
import { MockChatLlmClient } from '../../../src/agents/MockChatLlmClient.ts';
import { runToolLoop } from '../../../src/agents/anthropicToolLoop.ts';
import { StatementChatAgent } from '../../../src/agents/StatementChatAgent.ts';
import { NotFoundError } from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { InMemoryChatRepository } from '../../fakes/InMemoryChatRepository.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

class RecordingTelemetry implements IAgentTelemetry {
  readonly turns: AgentTurn[] = [];
  readonly votes: AgentFeedback[] = [];
  readonly ended: [AgentName, string, string][] = [];
  recordTurn(turn: AgentTurn): void {
    this.turns.push(turn);
  }
  recordFeedback(feedback: AgentFeedback): void {
    this.votes.push(feedback);
  }
  endSession(agentName: AgentName, accountId: string, sessionId: string): void {
    this.ended.push([agentName, accountId, sessionId]);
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

const NAME = 'Padaria Estrela';
const DESCRIPTION = 'Bolo de aniversário da Ana';

/** The person account with one purchase, so there is a name and a description to hide. */
function setupWithPurchase(llm?: IChatLlmClient) {
  const setup = setupStatementAgent(llm);
  const { accountId } = setup;
  const entry = { accountId, category: 'FOOD' as const, description: DESCRIPTION, counterpartyName: NAME };
  setup.services.ledger.record({ ...entry, type: 'PIX_IN', direction: 'CREDIT', amount: Money.fromCents(10_000) });
  setup.services.ledger.record({ ...entry, type: 'CARD_PURCHASE', direction: 'DEBIT', amount: Money.fromCents(3_500) });
  return setup;
}

describe('StatementChatAgent telemetry text', () => {
  it('mock turn: the screen keeps the name, telemetry gets a label', async () => {
    const { agent, accountId, telemetry } = setupWithPurchase();
    const reply = await agent.ask(accountId, 'Quanto paguei à padaria estrela?');

    expect(reply.content).toContain(NAME);
    const [turn] = telemetry.turns;
    expect(turn?.userText).toBe('Quanto paguei à Contato 1?');
    expect(turn?.replyText).toContain('Contato 1');
    expect(turn?.replyText).not.toContain(NAME);
    expect(turn?.replyMessageId).toBe(reply.id);
    expect(agent.conversation(accountId)[0]?.content).toBe('Quanto paguei à padaria estrela?');
  });

  it('llm turn: question, reply and tool content are cleaned, with one number for one name', async () => {
    const llm: IChatLlmClient = {
      source: 'llm',
      reply: async ({ recorder, toolbox }) => {
        const label = toolbox.counterpartyLabel(NAME);
        recorder?.recordToolCall({
          name: 'search_transactions',
          latencyMs: 1,
          success: true,
          input: { text: NAME },
          output: { counterparty: label, note: DESCRIPTION },
        });
        return `Você pagou R$ 35,00 à ${NAME} (${DESCRIPTION}).`;
      },
    };
    const { agent, accountId, telemetry } = setupWithPurchase(llm);
    const reply = await agent.ask(accountId, `O que comprei na ${NAME}?`);

    expect(reply.content).toBe(`Você pagou R$ 35,00 à ${NAME} (${DESCRIPTION}).`);
    const [turn] = telemetry.turns;
    expect(turn?.userText).toBe('O que comprei na Contato 1?');
    expect(turn?.replyText).toBe('Você pagou R$ 35,00 à Contato 1 ([…]).');
    expect(turn?.recorder.toolCalls[0]).toMatchObject({
      input: { text: 'Contato 1' },
      output: { counterparty: 'Contato 1', note: '[…]' },
    });
  });

  it('balance summary: the same cleaning applies to its question and answer', async () => {
    const { services, tracker, accountId, telemetry } = setupWithPurchase();
    const llm = { source: 'llm' as const, summarize: async () => `O maior gasto foi na ${NAME}.` };
    const agent = new BalanceSummaryAgent(services.insights, llm, new MockLlmClient(), tracker, undefined, telemetry);
    const result = await agent.summarize({ accountId, period: '30d', question: `Quanto foi na ${NAME}?` });

    expect(result.summary).toBe(`O maior gasto foi na ${NAME}.`);
    expect(telemetry.turns[0]).toMatchObject({ userText: 'Quanto foi na Contato 1?', replyText: 'O maior gasto foi na Contato 1.' });
    expect(telemetry.turns[0]?.replyMessageId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('balance summary without a question sends an empty user text', async () => {
    const { services, tracker, accountId, telemetry } = setupWithPurchase();
    const agent = new BalanceSummaryAgent(services.insights, new MockLlmClient(), new MockLlmClient(), tracker, undefined, telemetry);
    await agent.summarize({ accountId, period: '30d' });

    expect(telemetry.turns[0]?.userText).toBe('');
  });
});

describe('StatementChatAgent session end', () => {
  it('new conversation ends the previous session', async () => {
    const { agent, accountId, telemetry } = setupStatementAgent();
    await agent.ask(accountId, 'qual meu saldo?');
    agent.startNewConversation(accountId);

    expect(telemetry.ended).toEqual([['statement-chat', accountId, telemetry.turns[0]?.sessionId]]);
  });

  it('ends nothing when there was no conversation, or it was empty', () => {
    const { agent, accountId, telemetry } = setupStatementAgent();
    agent.startNewConversation(accountId);
    agent.startNewConversation(accountId);

    expect(telemetry.ended).toEqual([]);
  });
});

describe('StatementChatAgent feedback', () => {
  it('stores the vote, sends a score for that message and a product event without text', async () => {
    const { agent, accountId, telemetry, tracker } = setupStatementAgent();
    const reply = await agent.ask(accountId, 'qual meu saldo?');
    agent.giveFeedback(accountId, reply.id, 'up');

    expect(agent.conversation(accountId)[1]?.feedback).toBe('up');
    expect(telemetry.votes).toEqual([
      { agentName: 'statement-chat', accountId, sessionId: reply.conversationId, messageId: reply.id, value: 'up' },
    ]);
    expect(tracker.events.at(-1)).toMatchObject({
      event: 'agent_feedback_given',
      properties: { accountId, agent: 'statement-chat', value: 'up' },
    });
  });

  it('voting again changes the vote', async () => {
    const { agent, accountId, telemetry } = setupStatementAgent();
    const reply = await agent.ask(accountId, 'qual meu saldo?');
    agent.giveFeedback(accountId, reply.id, 'up');
    agent.giveFeedback(accountId, reply.id, 'down');

    expect(agent.conversation(accountId)[1]?.feedback).toBe('down');
    expect(telemetry.votes.map((vote) => vote.value)).toEqual(['up', 'down']);
  });

  it("rejects another account's message, a question and an unknown id", async () => {
    const { agent, accountId, merchantAccount, telemetry } = setupStatementAgent();
    const reply = await agent.ask(accountId, 'qual meu saldo?');
    const question = agent.conversation(accountId)[0];

    expect(() => agent.giveFeedback(merchantAccount.id, reply.id, 'up')).toThrow(NotFoundError);
    expect(() => agent.giveFeedback(accountId, question?.id ?? '', 'up')).toThrow(NotFoundError);
    expect(() => agent.giveFeedback(accountId, 'nope', 'up')).toThrow(NotFoundError);
    expect(telemetry.votes).toEqual([]);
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
    expect(recorder.toolCalls).toEqual([
      expect.objectContaining({ name: 'get_balance', success: true, input: {}, output: { balanceCents: 1000 } }),
    ]);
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
