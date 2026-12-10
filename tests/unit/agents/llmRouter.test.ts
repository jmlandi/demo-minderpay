import { describe, expect, it } from 'vitest';
import { RoutedChatLlmClient, type ConversationProviderStore } from '../../../src/agents/RoutedLlmClient.ts';
import { LlmRouter, OPENAI_SHARE } from '../../../src/agents/llmRouter.ts';
import type { IChatLlmClient } from '../../../src/agents/IChatLlmClient.ts';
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
});
