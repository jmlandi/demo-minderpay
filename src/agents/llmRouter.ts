/**
 * What it is: picks which LLM provider answers, and keeps that choice for a conversation.
 * Why it exists: with one key the choice is obvious. With both keys, each balance summary and each NEW statement
 *   conversation draws a provider at random (OPENAI_SHARE of the draws go to OpenAI). A conversation keeps its
 *   provider from the first message to the last, so the model never changes in the middle of a chat.
 * Used by: RoutedLlmClient.ts (summary and statement), createLlmClient.ts.
 */
import type { LlmProvider } from '../domain/llmProvider.ts';

/**
 * Share of new conversations that use OpenAI when both keys are set (0.5 = 50%).
 * It is a constant on purpose: change it here and restart the app. Conversations already started keep their provider.
 */
export const OPENAI_SHARE = 0.5;

export class LlmRouter {
  /**
   * @param available providers that have a key.
   * @param random returns a number in [0, 1). Tests replace it to get a fixed draw.
   */
  constructor(
    private readonly available: readonly LlmProvider[],
    private readonly random: () => number = Math.random,
  ) {}

  /**
   * Provider for a conversation. A stored provider that still has a key is kept. Otherwise: the only available
   * provider, or a draw when both keys are set. Null when there is no key at all.
   */
  choose(stored: LlmProvider | null): LlmProvider | null {
    if (stored && this.available.includes(stored)) return stored;
    if (this.available.length === 0) return null;
    if (this.available.length === 1) return this.available[0] ?? null;
    return this.random() < OPENAI_SHARE ? 'openai' : 'anthropic';
  }
}
