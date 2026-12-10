/**
 * What it is: statement web controller — "List" tab (entries by day) and "Chat" tab (agent).
 * Why it exists: fetches the transactions page, groups it by day (Brasília time) and renders;
 *   in the conversation, sends the question to the agent with the SESSION's account and the screen's language, and goes back to the
 *   page (PRG pattern).
 * Used by: routes/web.routes.ts.
 */
import type { Context } from 'hono';
import type { StatementChatAgent } from '../../agents/StatementChatAgent.ts';
import type { MessageFeedback } from '../../domain/entities/ChatMessage.ts';
import type { TransactionJson } from '../../domain/entities/Transaction.ts';
import type { TransactionDirection } from '../../domain/enums.ts';
import { i18nOf } from '../../middlewares/locale.ts';
import type { WebEnv } from '../../middlewares/session.ts';
import type { TransactionService } from '../../services/TransactionService.ts';
import { dayKey, type Formatter } from '../../views/format.ts';
import { StatementChatPage } from '../../views/pages/StatementChatPage.tsx';
import { type DirectionFilter, type StatementDay, StatementPage } from '../../views/pages/StatementPage.tsx';

const PAGE_SIZE = 30;
const DIRECTION_BY_FILTER: Record<DirectionFilter, TransactionDirection | undefined> = {
  all: undefined,
  CREDIT: 'CREDIT',
  DEBIT: 'DEBIT',
};

export class StatementWebController {
  constructor(
    private readonly transactions: TransactionService,
    private readonly chat: StatementChatAgent,
  ) {}

  /** GET /statement?direction=all|CREDIT|DEBIT&page=N (shows from page 1 to N). */
  show(c: Context<WebEnv>, filter: DirectionFilter, page: number) {
    const { account } = c.get('session');
    const { t, fmt } = i18nOf(c);
    const limit = PAGE_SIZE * page;
    const result = this.transactions.statement(account.id, { direction: DIRECTION_BY_FILTER[filter] }, { page: 1, limit });
    const hasMore = result.total > limit;
    return c.render(
      <StatementPage
        filter={filter}
        days={groupByDay(result.items.map((transaction) => transaction.toJSON()), fmt)}
        nextPageHref={hasMore ? `/statement?direction=${filter}&page=${page + 1}` : undefined}
      />,
      pageProps(t.statement.title),
    );
  }

  /** GET /statement?tab=chat — the ready-made questions change with the customer type and the language. */
  showChat(c: Context<WebEnv>) {
    const { customer, account } = c.get('session');
    const { t } = i18nOf(c);
    const messages = this.chat.conversation(account.id).map((message) => message.toJSON());
    return c.render(
      <StatementChatPage messages={messages} suggestions={t.chat.suggestions[customer.type]} />,
      pageProps(t.statement.title),
    );
  }

  /** POST /statement/chat — asks the agent and goes back to the conversation, scrolling to the answer. */
  async ask(c: Context<WebEnv>, question: string) {
    await this.chat.ask(c.get('session').account.id, question, i18nOf(c).locale);
    return c.redirect('/statement?tab=chat#latest');
  }

  /** POST /statement/chat/feedback — stores the vote and goes back to the answer that got it. */
  giveFeedback(c: Context<WebEnv>, messageId: string, value: MessageFeedback) {
    this.chat.giveFeedback(c.get('session').account.id, messageId, value);
    return c.redirect(`/statement?tab=chat#feedback-${messageId}`);
  }

  /** POST /statement/chat/new */
  newConversation(c: Context<WebEnv>) {
    this.chat.startNewConversation(c.get('session').account.id);
    return c.redirect('/statement?tab=chat');
  }
}

function pageProps(title: string) {
  return { title, nav: 'statement', signedIn: true } as const;
}

/** Groups while keeping the order (most recent first). The day label comes out in the screen's language. */
function groupByDay(transactions: TransactionJson[], fmt: Formatter): StatementDay[] {
  const days: StatementDay[] = [];
  for (const transaction of transactions) {
    const label = fmt.dayLabel(transaction.createdAt);
    const last = days.at(-1);
    if (last && dayKey(last.transactions[0]?.createdAt ?? '') === dayKey(transaction.createdAt)) {
      last.transactions.push(transaction);
    } else {
      days.push({ label, transactions: [transaction] });
    }
  }
  return days;
}
