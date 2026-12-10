/**
 * What it is: tests of createLlmClient and createChatLlmClient, the factories that pick the writer from .env.
 * Why it exists: the app must never break for lack of a key. With no key, or in mock mode, the template
 *   writer answers; with a key, the LLM writer does. Each combination of keys is checked here, with fake keys
 *   and no network (the clients are only built, never called).
 * Used by: `npm test`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  availableProviders,
  createChatLlmClient,
  createLlmClient,
  DEFAULT_AGENT_CONFIG,
  type AgentConfig,
} from '../../../src/agents/createLlmClient.ts';
import { MockChatLlmClient } from '../../../src/agents/MockChatLlmClient.ts';
import { MockLlmClient } from '../../../src/agents/MockLlmClient.ts';
import type { LlmProvider } from '../../../src/domain/llmProvider.ts';
import type { ConversationProviderStore } from '../../../src/agents/RoutedLlmClient.ts';

/** Config in llm mode with the given keys (an empty string means "no key"). */
function llmConfig(anthropicKey: string, openaiKey: string): AgentConfig {
  return {
    ...DEFAULT_AGENT_CONFIG,
    mode: 'llm',
    anthropic: { apiKey: anthropicKey, model: 'claude-haiku-5-5' },
    openai: { apiKey: openaiKey, model: 'gpt-4.1-mini' },
  };
}

/** A store that remembers nothing, enough for building the chat client. */
const emptyStore: ConversationProviderStore = {
  conversationProvider: (): LlmProvider | null => null,
  setConversationProvider: () => {},
};

describe('availableProviders', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is empty in mock mode, even when keys are set', () => {
    const config = { ...llmConfig('key-a', 'key-o'), mode: 'mock' as const };
    expect(availableProviders(config)).toEqual([]);
  });

  it('lists only Anthropic when only its key is set', () => {
    expect(availableProviders(llmConfig('key-a', ''))).toEqual(['anthropic']);
  });

  it('lists only OpenAI when only its key is set', () => {
    expect(availableProviders(llmConfig('', 'key-o'))).toEqual(['openai']);
  });

  it('lists both providers when both keys are set, Anthropic first', () => {
    expect(availableProviders(llmConfig('key-a', 'key-o'))).toEqual(['anthropic', 'openai']);
  });

  it('warns and returns nothing when llm mode has no key at all', () => {
    expect(availableProviders(llmConfig('', ''))).toEqual([]);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('using the mock'));
  });

  it('does not warn in mock mode', () => {
    availableProviders({ ...DEFAULT_AGENT_CONFIG });
    expect(console.warn).not.toHaveBeenCalled();
  });
});

describe('createLlmClient', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives the template writer in mock mode, whatever keys are set', () => {
    const client = createLlmClient({ ...llmConfig('key-a', 'key-o'), mode: 'mock' });
    expect(client).toBeInstanceOf(MockLlmClient);
  });

  it('falls back to the template writer in llm mode with no key', () => {
    expect(createLlmClient(llmConfig('', ''))).toBeInstanceOf(MockLlmClient);
  });

  it('uses the LLM writer when only the Anthropic key is set', () => {
    expect(createLlmClient(llmConfig('key-a', '')).source).toBe('llm');
  });

  it('uses the LLM writer when only the OpenAI key is set', () => {
    expect(createLlmClient(llmConfig('', 'key-o')).source).toBe('llm');
  });

  it('uses the LLM writer, routing between both providers, when both keys are set', () => {
    expect(createLlmClient(llmConfig('key-a', 'key-o')).source).toBe('llm');
  });
});

describe('createChatLlmClient', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives the demo chat in mock mode, whatever keys are set', () => {
    const client = createChatLlmClient({ ...llmConfig('key-a', 'key-o'), mode: 'mock' }, emptyStore);
    expect(client).toBeInstanceOf(MockChatLlmClient);
  });

  it('falls back to the demo chat in llm mode with no key', () => {
    expect(createChatLlmClient(llmConfig('', ''), emptyStore)).toBeInstanceOf(MockChatLlmClient);
  });

  it('uses the LLM chat when only the Anthropic key is set', () => {
    expect(createChatLlmClient(llmConfig('key-a', ''), emptyStore).source).toBe('llm');
  });

  it('uses the LLM chat when only the OpenAI key is set', () => {
    expect(createChatLlmClient(llmConfig('', 'key-o'), emptyStore).source).toBe('llm');
  });

  it('uses the LLM chat, routing between both providers, when both keys are set', () => {
    expect(createChatLlmClient(llmConfig('key-a', 'key-o'), emptyStore).source).toBe('llm');
  });
});
