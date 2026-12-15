/**
 * What it is: tests that an agent's deadline really cancels the model call (fake providers, no network).
 * Why it exists: the user already got the template answer, so any later call only spends tokens.
 * Used by: `npm test`.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { AnthropicChatLlmClient } from '../../../src/agents/AnthropicChatLlmClient.ts';
import { AnthropicLlmClient } from '../../../src/agents/AnthropicLlmClient.ts';
import { BalanceSummaryAgent } from '../../../src/agents/BalanceSummaryAgent.ts';
import { MockChatLlmClient } from '../../../src/agents/MockChatLlmClient.ts';
import { MockLlmClient } from '../../../src/agents/MockLlmClient.ts';
import { OpenAiChatLlmClient } from '../../../src/agents/OpenAiChatLlmClient.ts';
import { OpenAiLlmClient } from '../../../src/agents/OpenAiLlmClient.ts';
import { OpenAiHttpTransport, type OpenAiTransport } from '../../../src/agents/openAiChat.ts';
import { StatementChatAgent } from '../../../src/agents/StatementChatAgent.ts';
import type { AgentTurn, IAgentTelemetry } from '../../../src/analytics/AgentTelemetry.ts';
import { InMemoryChatRepository } from '../../fakes/InMemoryChatRepository.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

const TIMEOUT_MS = 20;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * How the fake model behaves:
 * - "late": answers after the deadline asking for a tool, and ignores cancellation (only the loop can stop it);
 * - "hangs": never answers, and fails only when cancelled, like a real request.
 */
type Behaviour = 'late' | 'hangs';

function fakeModel<T>(behaviour: Behaviour, toolRequest: T) {
  const signals: (AbortSignal | undefined)[] = [];
  const call = async (signal: AbortSignal | undefined): Promise<T> => {
    signals.push(signal);
    if (behaviour === 'late') {
      await pause(TIMEOUT_MS * 2);
      return toolRequest;
    }
    return new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))));
  };
  return { signals, call };
}

function anthropic(behaviour: Behaviour) {
  const model = fakeModel(behaviour, {
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', id: 't1', name: 'get_balance', input: {} }],
    usage: { input_tokens: 1, output_tokens: 1 },
  });
  const client = {
    messages: { create: (_params: unknown, options?: { signal?: AbortSignal }) => model.call(options?.signal) },
  } as unknown as Anthropic;
  return {
    signals: model.signals,
    chat: new AnthropicChatLlmClient(client, 'model', 'system'),
    summary: new AnthropicLlmClient(client, 'model', 'system'),
  };
}

function openAi(behaviour: Behaviour) {
  const model = fakeModel(behaviour, {
    choices: [
      {
        finish_reason: 'tool_calls',
        message: {
          content: null,
          tool_calls: [{ id: 'c1', type: 'function' as const, function: { name: 'get_balance', arguments: '{}' } }],
        },
      },
    ],
  });
  const transport: OpenAiTransport = { createCompletion: (_body, signal) => model.call(signal) };
  return {
    signals: model.signals,
    chat: new OpenAiChatLlmClient(transport, 'model', 'system'),
    summary: new OpenAiLlmClient(transport, 'model', 'system'),
  };
}

/** Keeps what each turn had recorded at the moment it was reported. */
function spyTelemetry() {
  const reported: (string | null)[][] = [];
  const telemetry: IAgentTelemetry = {
    recordTurn: (turn: AgentTurn) => void reported.push(turn.recorder.modelCalls.map((call) => call.errorType)),
    recordFeedback: () => undefined,
    endSession: () => undefined,
  };
  return { telemetry, reported };
}

describe.each([
  ['Claude', anthropic],
  ['OpenAI', openAi],
])('%s past the deadline', (_name, provider) => {
  function chatAgent(behaviour: Behaviour) {
    const world = createFakeWorld();
    const model = provider(behaviour);
    const { telemetry, reported } = spyTelemetry();
    const agent = new StatementChatAgent(
      world.services.insights,
      new InMemoryChatRepository(),
      model.chat,
      new MockChatLlmClient(),
      world.tracker,
      TIMEOUT_MS,
      telemetry,
    );
    return { ask: () => agent.ask(world.personAccount.id, 'qual meu saldo?'), signals: model.signals, reported };
  }

  function summaryAgent(behaviour: Behaviour) {
    const world = createFakeWorld();
    const model = provider(behaviour);
    const { telemetry, reported } = spyTelemetry();
    const agent = new BalanceSummaryAgent(
      world.services.insights,
      model.summary,
      new MockLlmClient(),
      world.tracker,
      TIMEOUT_MS,
      telemetry,
    );
    return {
      ask: () => agent.summarize({ accountId: world.personAccount.id, period: '7d' }),
      signals: model.signals,
      reported,
    };
  }

  it.each([
    ['chat', chatAgent],
    ['summary', summaryAgent],
  ])('%s: answers with the template, cancels the call and starts no new one', async (_agent, build) => {
    const { ask, signals } = build('late');
    expect((await ask()).source).toBe('mock');
    await pause(TIMEOUT_MS * 8);
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(true);
  });

  it.each([
    ['chat', chatAgent],
    ['summary', summaryAgent],
  ])('%s: the cancelled call is already recorded when the turn is reported', async (_agent, build) => {
    const { ask, reported } = build('hangs');
    expect((await ask()).source).toBe('mock');
    expect(reported).toEqual([['timeout']]);
  });
});

describe('OpenAiHttpTransport cancellation', () => {
  it('cancels the HTTP request when the agent gives up', async () => {
    const fetchImpl = ((_url: string, init: RequestInit) =>
      new Promise((_, reject) =>
        init.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      )) as unknown as typeof fetch;
    const agentDeadline = new AbortController();
    const pending = new OpenAiHttpTransport('sk-test', fetchImpl).createCompletion({ model: 'm' }, agentDeadline.signal);
    agentDeadline.abort();
    await expect(pending).rejects.toThrow('aborted');
  });
});
