/**
 * What it is: a message in the conversation with the statement agent (user question or agent answer).
 * Why it exists: the conversation is saved so the user can review it and the agent has context
 *   ("and last month?" depends on the previous question).
 * Used by: StatementChatAgent and the conversation repository.
 */
import { randomUUID } from 'node:crypto';

export type ChatRole = 'user' | 'assistant';
export type ChatSource = 'llm' | 'mock';
/** The user's vote on an answer. */
export type MessageFeedback = 'up' | 'down';

export interface ChatMessageProps {
  id: string;
  conversationId: string;
  role: ChatRole;
  content: string;
  /** Answers only: whether it came from Claude or from demo mode. */
  source: ChatSource | null;
  createdAt: string;
  /** Answers only: the user's thumbs up or down; null while there is no vote. */
  feedback: MessageFeedback | null;
}

export class ChatMessage {
  private constructor(private readonly props: ChatMessageProps) {}

  /** Creates a new message. Its text is never edited afterwards; only the vote can change. */
  static create(conversationId: string, role: ChatRole, content: string, source: ChatSource | null = null): ChatMessage {
    return new ChatMessage({
      id: randomUUID(),
      conversationId,
      role,
      content,
      source,
      createdAt: new Date().toISOString(),
      feedback: null,
    });
  }

  /** Rebuilds a message read from the database. */
  static restore(props: ChatMessageProps): ChatMessage {
    return new ChatMessage(props);
  }

  get id(): string {
    return this.props.id;
  }
  get conversationId(): string {
    return this.props.conversationId;
  }
  get role(): ChatRole {
    return this.props.role;
  }
  get content(): string {
    return this.props.content;
  }
  get source(): ChatSource | null {
    return this.props.source;
  }
  get createdAt(): string {
    return this.props.createdAt;
  }
  get feedback(): MessageFeedback | null {
    return this.props.feedback;
  }

  toJSON(): ChatMessageProps {
    return { ...this.props };
  }
}
