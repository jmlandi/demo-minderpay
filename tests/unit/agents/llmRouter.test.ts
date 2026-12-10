import { describe, expect, it } from 'vitest';
import { AgentTurnRecorder } from '../../../src/analytics/AgentTelemetry.ts';
import { RoutedChatLlmClient, RoutedLlmClient, type ConversationProviderStore } from '../../../src/agents/RoutedLlmClient.ts';
import { LlmRouter, OPENAI_SHARE } from '../../../src/agents/llmRouter.ts';
import type { IChatLlmClient } from '../../../src/agents/IChatLlmClient.ts';
import type { ILlmClient } from '../../../src/agents/ILlmClient.ts';
import type { LlmProvider } from '../../../src/domain/llmProvider.ts';

/** A random source that returns the values in order, then keeps repeating the last one. */
function draws(...values: number[]) {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)] ?? 0;
}

describe('LlmRouter', () => {
  it('the OpenAI share is 50%', () => {
    expect(OPENAI_SHARE).toBe(0.5);
  });

  it('with only OpenAI, always OpenAI; with only Anthropic, always Anthropic', () => {
    expect(new LlmRouter(['openai']).choose(null)).toBe('openai');
    expect(new LlmRouter(['anthropic']).choose(null)).toBe('anthropic');
  });

  it('with no key, no provider', () => {
    expect(new LlmRouter([]).choose(null)).toBeNull();
  });

  it('with both keys, a draw below the share picks OpenAI and a draw at or above it picks Anthropic', () => {
    const router = new LlmRouter(['anthropic', 'openai'], draws(0.49, 0.5));
    expect(router.choose(null)).toBe('openai');
    expect(router.choose(null)).toBe('anthropic');
  });

  it('keeps a stored provider that still has a key, without drawing again', () => {
    const router = new LlmRouter(['anthropic', 'openai'], () => {
      throw new Error('must not draw');
    });
    expect(router.choose('openai')).toBe('openai');
    expect(router.choose('anthropic')).toBe('anthropic');
  });

  it('draws again when the stored provider has no key any more', () => {
    expect(new LlmRouter(['anthropic'], () => 0).choose('openai')).toBe('anthropic');
  });
});

describe('RoutedChatLlmClient', () => {
  /** Records which provider answered; the answer names the provider. */
  function fakeChat(provider: LlmProvider): IChatLlmClient & { calls: number } {
    return {
      source: 'llm',
      calls: 0,
      async reply() {
        this.calls += 1;
        return `answer from ${provider}`;
      },
    };
  }

  function memoryStore(): ConversationProviderStore & { saved: Map<string, LlmProvider> } {
    const saved = new Map<string, LlmProvider>();
    return {
      saved,
      conversationProvider: (id) => saved.get(id) ?? null,
      setConversationProvider: (id, provider) => saved.set(id, provider),
    };
  }

  const request = { conversationId: 'conv-1', question: 'quanto gastei?', history: [], toolbox: {} as never, locale: 'pt-BR' as const };

  it('keeps one provider for the whole conversation, even when a new draw would pick the other', async () => {
    const openai = fakeChat('openai');
    const anthropic = fakeChat('anthropic');
    const store = memoryStore();
    const router = new LlmRouter(['anthropic', 'openai'], draws(0.1, 0.9));
    const client = new RoutedChatLlmClient({ openai, anthropic }, router, store);

    expect(await client.reply(request)).toBe('answer from openai');
    expect(await client.reply(request)).toBe('answer from openai');
    expect(store.saved.get('conv-1')).toBe('openai');
    expect(anthropic.calls).toBe(0);
  });

  it('a new conversation draws its own provider', async () => {
    const openai = fakeChat('openai');
    const anthropic = fakeChat('anthropic');
    const store = memoryStore();
    const router = new LlmRouter(['anthropic', 'openai'], draws(0.1, 0.9));
    const client = new RoutedChatLlmClient({ openai, anthropic }, router, store);

    expect(await client.reply(request)).toBe('answer from openai');
    expect(await client.reply({ ...request, conversationId: 'conv-2' })).toBe('answer from anthropic');
  });

  it('throws when no provider is configured', async () => {
    const client = new RoutedChatLlmClient({}, new LlmRouter([]), memoryStore());
    await expect(client.reply(request)).rejects.toThrow('No LLM provider is configured.');
  });

  it('notes the provider and model before the call, so telemetry can label a later failure', async () => {
    const recorder = new AgentTurnRecorder();
    const client = new RoutedChatLlmClient(
      { openai: fakeChat('openai') },
      new LlmRouter(['openai']),
      memoryStore(),
      { openai: 'gpt-4.1-mini' },
    );
    await client.reply({ ...request, recorder });

    expect(recorder.attempt).toEqual({ provider: 'openai', model: 'gpt-4.1-mini' });
  });

  it('keeps the attempt when the provider call fails', async () => {
    const recorder = new AgentTurnRecorder();
    const failing: IChatLlmClient = {
      source: 'llm',
      reply: async () => {
        throw new Error('boom');
      },
    };
    const client = new RoutedChatLlmClient(
      { anthropic: failing },
      new LlmRouter(['anthropic']),
      memoryStore(),
      { anthropic: 'claude-haiku-5-5' },
    );
    await expect(client.reply({ ...request, recorder })).rejects.toThrow('boom');

    expect(recorder.attempt).toEqual({ provider: 'anthropic', model: 'claude-haiku-5-5' });
  });
});

describe('RoutedLlmClient', () => {
  it('notes the drawn provider and model on the summary call', async () => {
    const summary: ILlmClient = { source: 'llm', summarize: async () => 'summary text' };
    const recorder = new AgentTurnRecorder();
    const client = new RoutedLlmClient({ openai: summary }, new LlmRouter(['openai']), { openai: 'gpt-4.1-mini' });

    expect(await client.summarize({ recorder } as never)).toBe('summary text');
    expect(recorder.attempt).toEqual({ provider: 'openai', model: 'gpt-4.1-mini' });
  });
});
