/**
 * What it is: the LLM clients the agents receive when at least one provider has a key. They pick the provider and
 *   hand the call to it.
 * Why it exists: the summary is one-shot, so each call draws a provider. The statement chat is a conversation, so its
 *   provider is drawn once, saved on the conversation, and reused until the conversation ends.
 * Used by: createLlmClient.ts (summary and statement).
 */
import type { LlmProvider } from '../domain/llmProvider.ts';
import type { ChatRequest, IChatLlmClient } from './IChatLlmClient.ts';
import type { ILlmClient, SummaryRequest } from './ILlmClient.ts';
import type { LlmRouter } from './llmRouter.ts';

/** Where a conversation's provider is kept. The chat repository implements it. */
export interface ConversationProviderStore {
  conversationProvider(conversationId: string): LlmProvider | null;
  setConversationProvider(conversationId: string, provider: LlmProvider): void;
}

const NO_PROVIDER = 'No LLM provider is configured.';

/** Summary client: a fresh draw on every call. */
export class RoutedLlmClient implements ILlmClient {
  readonly source = 'llm';

  /**
   * @param models model id per provider, reported to telemetry when a call is attempted.
   */
  constructor(
    private readonly clients: Partial<Record<LlmProvider, ILlmClient>>,
    private readonly router: LlmRouter,
    private readonly models: Partial<Record<LlmProvider, string>> = {},
  ) {}

  async summarize(request: SummaryRequest): Promise<string> {
    const provider = this.router.choose(null);
    const client = provider ? this.clients[provider] : undefined;
    if (!provider || !client) throw new Error(NO_PROVIDER);
    request.recorder?.noteAttempt(provider, this.models[provider] ?? '');
    return client.summarize(request);
  }
}

/** Statement client: the conversation's provider is drawn at its first answer, then kept. */
export class RoutedChatLlmClient implements IChatLlmClient {
  readonly source = 'llm';

  /**
   * @param models model id per provider, reported to telemetry when a call is attempted.
   */
  constructor(
    private readonly clients: Partial<Record<LlmProvider, IChatLlmClient>>,
    private readonly router: LlmRouter,
    private readonly store: ConversationProviderStore,
    private readonly models: Partial<Record<LlmProvider, string>> = {},
  ) {}

  async reply(request: ChatRequest): Promise<string> {
    const stored = this.store.conversationProvider(request.conversationId);
    const provider = this.router.choose(stored);
    const client = provider ? this.clients[provider] : undefined;
    if (!provider || !client) throw new Error(NO_PROVIDER);
    // Saved before the call, so a failed answer doesn't draw a different provider on the next question.
    if (provider !== stored) this.store.setConversationProvider(request.conversationId, provider);
    request.recorder?.noteAttempt(provider, this.models[provider] ?? '');
    return client.reply(request);
  }
}
