/**
 * What it is: repository of conversations with the statement agent, in SQLite.
 * Why it exists: isolates the SQL; the rest of the app doesn't know the database is SQLite.
 * Used by: StatementChatAgent (via IChatRepository).
 */
import { randomUUID } from 'node:crypto';
import type { DatabaseConnection } from '../../database/connection.ts';
import { ChatMessage, type ChatRole, type ChatSource, type MessageFeedback } from '../../domain/entities/ChatMessage.ts';
import type { LlmProvider } from '../../domain/llmProvider.ts';
import type { IChatRepository } from '../interfaces/IChatRepository.ts';

interface ChatMessageRow {
  id: string;
  conversation_id: string;
  role: ChatRole;
  content: string;
  source: ChatSource | null;
  created_at: string;
  feedback: MessageFeedback | null;
}

export class SqliteChatRepository implements IChatRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Most recent conversation of the account. */
  findCurrentConversationId(accountId: string): string | null {
    const id = this.db
      .prepare('SELECT id FROM agent_conversations WHERE account_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
      .pluck()
      .get(accountId) as string | undefined;
    return id ?? null;
  }

  /** Opens a new conversation. */
  createConversation(accountId: string): string {
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO agent_conversations (id, account_id, created_at) VALUES (?, ?, ?)')
      .run(id, accountId, new Date().toISOString());
    return id;
  }

  /** Last messages (the subquery takes the newest; the outer one returns them in chronological order). */
  listMessages(conversationId: string, limit: number): ChatMessage[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM (
           SELECT *, rowid AS position FROM agent_messages WHERE conversation_id = ?
           ORDER BY created_at DESC, rowid DESC LIMIT ?
         ) ORDER BY created_at ASC, position ASC`,
      )
      .all(conversationId, limit) as ChatMessageRow[];
    return rows.map(toMessage);
  }

  /** The join is the ownership check: another account's message is not found. */
  findAccountMessage(accountId: string, messageId: string): ChatMessage | null {
    const row = this.db
      .prepare(
        `SELECT m.* FROM agent_messages m JOIN agent_conversations c ON c.id = m.conversation_id
         WHERE m.id = ? AND c.account_id = ?`,
      )
      .get(messageId, accountId) as ChatMessageRow | undefined;
    return row ? toMessage(row) : null;
  }

  /** Saves the vote. */
  setFeedback(messageId: string, feedback: MessageFeedback): void {
    this.db.prepare('UPDATE agent_messages SET feedback = ? WHERE id = ?').run(feedback, messageId);
  }

  /** Total messages of the conversation (the count is done in SQL, not by loading the rows). */
  countMessages(conversationId: string): number {
    return this.db
      .prepare('SELECT COUNT(*) FROM agent_messages WHERE conversation_id = ?')
      .pluck()
      .get(conversationId) as number;
  }

  /** Provider that answered the conversation, or null if no answer came yet. */
  conversationProvider(conversationId: string): LlmProvider | null {
    const row = this.db
      .prepare('SELECT provider FROM agent_conversations WHERE id = ?')
      .get(conversationId) as { provider: LlmProvider | null } | undefined;
    return row?.provider ?? null;
  }

  /** Saves the conversation's provider. */
  setConversationProvider(conversationId: string, provider: LlmProvider): void {
    this.db.prepare('UPDATE agent_conversations SET provider = ? WHERE id = ?').run(provider, conversationId);
  }

  /** Stores a message. */
  addMessage(message: ChatMessage): void {
    this.db
      .prepare(
        `INSERT INTO agent_messages (id, conversation_id, role, content, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(message.id, message.conversationId, message.role, message.content, message.source, message.createdAt);
  }
}

function toMessage(row: ChatMessageRow): ChatMessage {
  return ChatMessage.restore({
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    source: row.source,
    createdAt: row.created_at,
    feedback: row.feedback,
  });
}
