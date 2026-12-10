/**
 * What it is: contract of the repository of conversations with the statement agent.
 * Why it exists: the agent saves and reads the conversation without knowing it's SQLite.
 * Used by: StatementChatAgent; implemented by SqliteChatRepository and by the test fake.
 */
import type { ChatMessage } from '../../domain/entities/ChatMessage.ts';
import type { LlmProvider } from '../../domain/llmProvider.ts';

export interface IChatRepository {
  /** Provider that answered the conversation (null until its first answer). */
  conversationProvider(conversationId: string): LlmProvider | null;
  /** Records the provider of the conversation, so the model stays the same to its end. */
  setConversationProvider(conversationId: string, provider: LlmProvider): void;
  /** Id of the account's most recent conversation, or null if it never chatted. */
  findCurrentConversationId(accountId: string): string | null;
  /** Opens a new conversation and returns its id. */
  createConversation(accountId: string): string;
  /** Last `limit` messages of the conversation, in chronological order. */
  listMessages(conversationId: string, limit: number): ChatMessage[];
  /** Total messages stored in the conversation (not capped), used to number the turns. */
  countMessages(conversationId: string): number;
  addMessage(message: ChatMessage): void;
}
