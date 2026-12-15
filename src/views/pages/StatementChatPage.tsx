/**
 * What it is: the Statement's "Chat" tab — chat with the MindersPay Agent about the account's movements.
 * Why it exists: free-form questions ("how much did I spend on Uber?") answered with the statement's numbers.
 *   Works without JavaScript: each question is a POST; the page comes back (redirect) with the answer.
 *   public/js/agent.js adds the waiting bubble: the hidden elements marked data-agent-* are its hooks.
 * Used by: StatementWebController.
 */
import type { ChatMessageProps } from '../../domain/entities/ChatMessage.ts';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Chip } from '../components/Chip.tsx';
import { MAX_QUESTION_LENGTH } from '../../validators/limits.ts';
import { useI18n } from '../useI18n.ts';
import { StatementTabs } from './StatementPage.tsx';


export interface StatementChatPageProps {
  messages: ChatMessageProps[];
  /** Ready-made questions, adapted to the customer type (individual or merchant). */
  suggestions: string[];
  /** The previous question is still running, so the last one was not sent. */
  busy?: boolean;
}

/** Conversation + question field + summary shortcuts. */
export function StatementChatPage({ messages, suggestions, busy = false }: StatementChatPageProps) {
  const { t, fmt } = useI18n();
  const lastIndex = messages.length - 1;
  return (
    <div class="m-stack">
      <StatementTabs active="chat" />

      {messages.length === 0 ? (
        <div data-agent-intro>
          <Card variant="narrative" eyebrow={t.chat.introEyebrow}>
            <p class="m-chat__intro">{t.chat.intro}</p>
            <p class="m-chat__intro-hint">{t.chat.introHint}</p>
          </Card>
        </div>
      ) : null}

      {/* An empty chat still has its list, hidden: the script only has to show it. */}
      <ol class="m-chat" aria-label={t.chat.aria} hidden={messages.length === 0} data-agent-list>
          {messages.map((message, index) => (
            <li
              class={`m-chat__message m-chat__message--${message.role}`}
              id={index === lastIndex ? 'latest' : undefined}
            >
              <p class="m-chat__text">{keepCurrencyTogether(message.content)}</p>
              <span class="m-chat__meta">
                {message.role === 'assistant' ? `${message.source === 'llm' ? t.chat.sourceLlm : t.chat.sourceMock} · ` : ''}
                {fmt.time(message.createdAt)}
              </span>
              {message.role === 'assistant' ? <FeedbackForm message={message} /> : null}
            </li>
          ))}
          <li class="m-chat__message m-chat__message--user" hidden data-agent-user>
            <p class="m-chat__text" data-agent-question></p>
          </li>
          <li
            class="m-chat__message m-chat__message--assistant m-chat__pending"
            hidden
            data-agent-pending
            aria-live="polite"
            data-slow-text={t.chat.pendingSlow}
          >
            <p class="m-chat__text">
              <span class="m-chat__dots" aria-hidden="true">
                <span></span>
                <span></span>
                <span></span>
              </span>
              <span data-agent-status>{t.chat.pendingStatus}</span>
            </p>
          </li>
      </ol>

      {busy ? (
        <p class="m-notice" role="status">
          {t.chat.busyNotice}
        </p>
      ) : null}

      <div class="m-chat__suggestions" role="group" aria-label={t.chat.suggestionsAria}>
        {suggestions.map((suggestion) => (
          <form method="post" action="/statement/chat" data-agent-form="">
            <input type="hidden" name="question" value={suggestion} />
            <button class="m-chat__suggestion" type="submit" data-track="chat_suggestion" data-busy-label={t.chat.thinking}>
              {suggestion}
            </button>
          </form>
        ))}
      </div>

      <form class="m-form m-chat__form" method="post" action="/statement/chat" data-agent-form="">
        <div class="m-field">
          <label class="m-field__label" for="field-question">
            {t.chat.questionLabel}
          </label>
          <textarea
            class="m-field__input m-chat__input"
            id="field-question"
            name="question"
            rows={2}
            maxlength={MAX_QUESTION_LENGTH}
            placeholder={t.chat.placeholder}
            required
            aria-describedby="chat-data-notice"
          />
          <p class="m-chat__notice" id="chat-data-notice">
            {t.chat.dataNotice}
          </p>
        </div>
        <Button variant="primary" block track="chat_ask" busyLabel={t.chat.thinking}>
          {t.chat.ask}
        </Button>
      </form>

      <div class="m-chat__footer">
        <div class="m-chip-row" role="group" aria-label={t.chat.summariesAria}>
          <Chip tone="lavender" href="/summary?period=7d" track="summary_period" agentLock>
            {t.chat.summary7d}
          </Chip>
          <Chip tone="lavender" href="/summary?period=30d" track="summary_period" agentLock>
            {t.chat.summary30d}
          </Chip>
          <Chip tone="lavender" href="/summary?period=month" track="summary_period" agentLock>
            {t.chat.summaryMonth}
          </Chip>
        </div>
        {messages.length > 0 ? (
          <form method="post" action="/statement/chat/new">
            <Button variant="ghost" track="chat_new_conversation" agentLock>
              {t.chat.newConversation}
            </Button>
          </form>
        ) : null}
      </div>
    </div>
  );
}

/** Thumbs up and down for one answer: a plain form, so it works without JavaScript. The chosen one is "pressed". */
function FeedbackForm({ message }: { message: ChatMessageProps }) {
  const { t } = useI18n();
  const votes = [
    { value: 'up', icon: '👍', label: t.chat.helpful },
    { value: 'down', icon: '👎', label: t.chat.notHelpful },
  ] as const;
  return (
    <form class="m-chat__votes" id={`feedback-${message.id}`} method="post" action="/statement/chat/feedback">
      <input type="hidden" name="messageId" value={message.id} />
      {votes.map((vote) => (
        <button
          class="m-button m-chat__vote"
          type="submit"
          name="value"
          value={vote.value}
          aria-label={vote.label}
          aria-pressed={message.feedback === vote.value ? 'true' : 'false'}
        >
          <span aria-hidden="true">{vote.icon}</span>
        </button>
      ))}
    </form>
  );
}

/** In running text, "R$" and the number can't end up on different lines. */
function keepCurrencyTogether(text: string): string {
  return text.replace(/R\$ /g, 'R$ ');
}
