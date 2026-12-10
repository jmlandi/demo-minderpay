/**
 * What it is: picks which "writers" the agents use (summary and statement), according to .env.
 * Why it exists: AGENT_MODE=mock (default) needs nothing. AGENT_MODE=llm uses whichever provider has a key:
 *   only Anthropic, only OpenAI, or both (then each new conversation draws one, see llmRouter.ts).
 *   With no key the mock answers, and the app never breaks because of it.
 * Used by: container.ts.
 */
import Anthropic from '@anthropic-ai/sdk';
import { AnthropicChatLlmClient } from './AnthropicChatLlmClient.ts';
import { AnthropicLlmClient } from './AnthropicLlmClient.ts';
import type { IChatLlmClient } from './IChatLlmClient.ts';
import type { ILlmClient } from './ILlmClient.ts';
import { loadPrompt, loadSystemPrompt } from './llmInputs.ts';
import { LlmRouter } from './llmRouter.ts';
import type { LlmProvider } from '../domain/llmProvider.ts';
import { MockChatLlmClient } from './MockChatLlmClient.ts';
import { MockLlmClient } from './MockLlmClient.ts';
import { OpenAiChatLlmClient } from './OpenAiChatLlmClient.ts';
import { OpenAiLlmClient } from './OpenAiLlmClient.ts';
import { OpenAiHttpTransport } from './openAiChat.ts';
import { type ConversationProviderStore, RoutedChatLlmClient, RoutedLlmClient } from './RoutedLlmClient.ts';

/** Deadline of each HTTP call to Claude (the agent has its own total deadline). */
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 1;

export interface ProviderSettings {
  apiKey: string;
  model: string;
}

export interface AgentConfig {
  mode: 'mock' | 'llm';
  anthropic: ProviderSettings;
  openai: ProviderSettings;
}

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  mode: 'mock',
  anthropic: { apiKey: '', model: 'claude-haiku-5-5' },
  openai: { apiKey: '', model: 'gpt-4.1-mini' },
};

/** Providers that have a key, when the mode is llm. Warns when llm is asked but no key is set. */
export function availableProviders(config: AgentConfig): LlmProvider[] {
  if (config.mode === 'mock') return [];
  const providers: LlmProvider[] = [];
  if (config.anthropic.apiKey) providers.push('anthropic');
  if (config.openai.apiKey) providers.push('openai');
  if (providers.length === 0) {
    console.warn('[agent] AGENT_MODE=llm without ANTHROPIC_API_KEY or OPENAI_API_KEY: using the mock.');
  }
  return providers;
}

/** Summary writer: Claude, OpenAI (or both, drawn per call), or the mock when no key is set. */
export function createLlmClient(config: AgentConfig): ILlmClient {
  const providers = availableProviders(config);
  if (providers.length === 0) return new MockLlmClient();
  const clients: Partial<Record<LlmProvider, ILlmClient>> = {};
  if (providers.includes('anthropic')) {
    clients.anthropic = new AnthropicLlmClient(anthropicSdk(config.anthropic), config.anthropic.model, loadSystemPrompt());
  }
  if (providers.includes('openai')) {
    clients.openai = new OpenAiLlmClient(new OpenAiHttpTransport(config.openai.apiKey), config.openai.model);
  }
  return new RoutedLlmClient(clients, new LlmRouter(providers), modelsOf(config));
}

/** Statement writer. The conversation's provider is kept in the store (the chat repository). */
export function createChatLlmClient(config: AgentConfig, store: ConversationProviderStore): IChatLlmClient {
  const providers = availableProviders(config);
  if (providers.length === 0) return new MockChatLlmClient();
  const prompt = loadPrompt('statement-chat.md');
  const clients: Partial<Record<LlmProvider, IChatLlmClient>> = {};
  if (providers.includes('anthropic')) {
    clients.anthropic = new AnthropicChatLlmClient(anthropicSdk(config.anthropic), config.anthropic.model, prompt);
  }
  if (providers.includes('openai')) {
    clients.openai = new OpenAiChatLlmClient(new OpenAiHttpTransport(config.openai.apiKey), config.openai.model, prompt);
  }
  return new RoutedChatLlmClient(clients, new LlmRouter(providers), store, modelsOf(config));
}

/** Model id per provider, so telemetry names the model that was asked for, even when the call fails. */
function modelsOf(config: AgentConfig): Partial<Record<LlmProvider, string>> {
  return { anthropic: config.anthropic.model, openai: config.openai.model };
}

function anthropicSdk(settings: ProviderSettings): Anthropic {
  return new Anthropic({ apiKey: settings.apiKey, timeout: REQUEST_TIMEOUT_MS, maxRetries: MAX_RETRIES });
}
