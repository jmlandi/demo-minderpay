/**
 * What it is: picks which "writer" each agent uses (summary and statement), according to .env.
 * Why it exists: AGENT_MODE=mock (default) needs nothing; AGENT_MODE=llm uses Claude.
 *   If LLM is requested without an ANTHROPIC_API_KEY, we warn and carry on with the mock — the app never breaks because of it.
 * Used by: container.ts.
 */
import Anthropic from '@anthropic-ai/sdk';
import { AnthropicChatLlmClient } from './AnthropicChatLlmClient.ts';
import { AnthropicLlmClient, loadPrompt, loadSystemPrompt } from './AnthropicLlmClient.ts';
import type { IChatLlmClient } from './IChatLlmClient.ts';
import { MockChatLlmClient } from './MockChatLlmClient.ts';
import type { ILlmClient } from './ILlmClient.ts';
import { MockLlmClient } from './MockLlmClient.ts';

/** Deadline of each HTTP call to Claude (the agent has its own total deadline). */
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 1;

export interface AgentConfig {
  mode: 'mock' | 'llm';
  apiKey: string;
  model: string;
}

export const DEFAULT_AGENT_CONFIG: AgentConfig = { mode: 'mock', apiKey: '', model: 'claude-haiku-5-5' };

/** Anthropic client, or null when the mode is mock or the key is missing (then the agents use the mock). */
function createAnthropic(config: AgentConfig): Anthropic | null {
  if (config.mode === 'mock') return null;
  if (!config.apiKey) {
    console.warn('[agent] AGENT_MODE=llm without ANTHROPIC_API_KEY: using the mock.');
    return null;
  }
  return new Anthropic({ apiKey: config.apiKey, timeout: REQUEST_TIMEOUT_MS, maxRetries: MAX_RETRIES });
}

/** Writer of the balance summary (Claude or mock). */
export function createLlmClient(config: AgentConfig): ILlmClient {
  const client = createAnthropic(config);
  return client ? new AnthropicLlmClient(client, config.model, loadSystemPrompt()) : new MockLlmClient();
}

/** Who answers questions about the statement (Claude or demo mode). */
export function createChatLlmClient(config: AgentConfig): IChatLlmClient {
  const client = createAnthropic(config);
  return client ? new AnthropicChatLlmClient(client, config.model, loadPrompt('statement-chat.md')) : new MockChatLlmClient();
}
