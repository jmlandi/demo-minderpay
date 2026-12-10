/**
 * What it is: the Statement's "Chat" tab — chat with the MindersPay Agent about the account's movements.
 * Why it exists: free-form questions ("how much did I spend on Uber?") answered with the statement's numbers.
 *   Works without JavaScript: each question is a POST; the page comes back (redirect) with the answer.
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
}

/** Conversation + question field + summary shortcuts. */
export function StatementChatPage({ messages, suggestions }: StatementChatPageProps) {
  const { t, fmt } = useI18n();
  const lastIndex = messages.length - 1;
  return (
    <div class="m-stack">
      <StatementTabs active="chat" />

      {messages.length === 0 ? (
        <Card variant="narrative" eyebrow={t.chat.introEyebrow}>
          <p class="m-chat__intro">{t.chat.intro}</p>
          <p class="m-chat__intro-hint">{t.chat.introHint}</p>
        </Card>
      ) : (
        <ol class="m-chat" aria-label={t.chat.aria}>
          {messages.map((message, index) => (
            <li
              class={`m-chat__message m-chat__message--${message.role}`}
              id={index === lastIndex ? 'ultima' : undefined}
            >
              <p class="m-chat__text">{keepCurrencyTogether(message.content)}</p>
              <span class="m-chat__meta">
                {message.role === 'assistant' ? `${message.source === 'llm' ? t.chat.sourceLlm : t.chat.sourceMock} · ` : ''}
                {fmt.time(message.createdAt)}
              </span>
            </li>
          ))}
        </ol>
      )}

      <div class="m-chat__suggestions" role="group" aria-label={t.chat.suggestionsAria}>
        {suggestions.map((suggestion) => (
          <form method="post" action="/extrato/conversa">
            <input type="hidden" name="pergunta" value={suggestion} />
            <button class="m-chat__suggestion" type="submit" data-track="chat_suggestion">
              {suggestion}
            </button>
          </form>
        ))}
      </div>

      <form class="m-form m-chat__form" method="post" action="/extrato/conversa">
        <div class="m-field">
          <label class="m-field__label" for="field-pergunta">
            {t.chat.questionLabel}
          </label>
          <textarea
            class="m-field__input m-chat__input"
            id="field-pergunta"
            name="pergunta"
            rows={2}
            maxlength={MAX_QUESTION_LENGTH}
            placeholder={t.chat.placeholder}
            required
          />
        </div>
        <Button variant="primary" block track="chat_ask">
          {t.chat.ask}
        </Button>
      </form>

      <div class="m-chat__footer">
        <div class="m-chip-row" role="group" aria-label={t.chat.summariesAria}>
          <Chip tone="lavender" href="/resumo?periodo=7d" track="summary_period">
            {t.chat.summary7d}
          </Chip>
          <Chip tone="lavender" href="/resumo?periodo=30d" track="summary_period">
            {t.chat.summary30d}
          </Chip>
          <Chip tone="lavender" href="/resumo?periodo=month" track="summary_period">
            {t.chat.summaryMonth}
          </Chip>
        </div>
        {messages.length > 0 ? (
          <form method="post" action="/extrato/conversa/nova">
            <Button variant="ghost" track="chat_new_conversation">
              {t.chat.newConversation}
            </Button>
          </form>
        ) : null}
      </div>
    </div>
  );
}

/** In running text, "R$" and the number can't end up on different lines. */
function keepCurrencyTogether(text: string): string {
  return text.replace(/R\$ /g, 'R$ ');
}
