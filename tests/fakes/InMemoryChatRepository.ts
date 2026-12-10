/**
 * What it is: in-memory conversation repository, for tests.
 * Used by: StatementChatAgent unit tests.
 */
import { randomUUID } from 'node:crypto';
import type { ChatMessage } from '../../src/domain/entities/ChatMessage.ts';
import type { IChatRepository } from '../../src/repositories/interfaces/IChatRepository.ts';

export class InMemoryChatRepository implements IChatRepository {
  readonly conversations: { id: string; accountId: string }[] = [];
  readonly messages: ChatMessage[] = [];

  findCurrentConversationId(accountId: string): string | null {
    return this.conversations.filter((conversation) => conversation.accountId === accountId).at(-1)?.id ?? null;
  }

  createConversation(accountId: string): string {
    const id = randomUUID();
    this.conversations.push({ id, accountId });
    return id;
  }

  listMessages(conversationId: string, limit: number): ChatMessage[] {
    return this.messages.filter((message) => message.conversationId === conversationId).slice(-limit);
  }

  countMessages(conversationId: string): number {
    return this.messages.filter((message) => message.conversationId === conversationId).length;
  }

  addMessage(message: ChatMessage): void {
    this.messages.push(message);
  }
}
