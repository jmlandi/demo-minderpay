/**
 * What it is: statement screen — transactions grouped by day, with a money in/out filter.
 * Why it exists: it's where the user checks each movement. The filters are links (works without JS).
 * Used by: StatementWebController.
 */
import type { ClickId } from '../../analytics/trackingPlan.ts';
import type { TransactionJson } from '../../domain/entities/Transaction.ts';
import type { TransactionDirection } from '../../domain/enums.ts';
import { Button } from '../components/Button.tsx';
import { Chip } from '../components/Chip.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { Tabs } from '../components/Tabs.tsx';
import { TransactionItem } from '../components/TransactionItem.tsx';
import { useI18n } from '../useI18n.ts';

export type DirectionFilter = 'all' | TransactionDirection;

/** Statement tabs: the list of entries or the conversation with the agent. */
export function StatementTabs({ active }: { active: 'list' | 'chat' }) {
  const { t } = useI18n();
  return (
    <Tabs
      label={t.statement.tabsAria}
      items={[
        { href: '/statement', label: t.statement.tabList, active: active === 'list', track: 'statement_tab_list' },
        {
          href: '/statement?tab=chat',
          label: t.statement.tabChat,
          active: active === 'chat',
          track: 'statement_tab_chat',
        },
      ]}
    />
  );
}

export interface StatementDay {
  label: string;
  transactions: TransactionJson[];
}

export interface StatementPageProps {
  filter: DirectionFilter;
  days: StatementDay[];
  /** Link to the next page, when there are more transactions. */
  nextPageHref?: string;
}

/** Filters (the label comes from the dictionary, by the same value). */
const FILTERS: { value: DirectionFilter; tone: 'neutral' | 'mint' | 'coral'; track: ClickId }[] = [
  { value: 'all', tone: 'neutral', track: 'statement_filter_all' },
  { value: 'CREDIT', tone: 'mint', track: 'statement_filter_in' },
  { value: 'DEBIT', tone: 'coral', track: 'statement_filter_out' },
];

/** Statement grouped by day. */
export function StatementPage({ filter, days, nextPageHref }: StatementPageProps) {
  const { t } = useI18n();
  return (
    <div class="m-stack">
      <StatementTabs active="list" />
      <h1 class="m-page-title m-display">{t.statement.title}</h1>
      <div class="m-chip-row" role="group" aria-label={t.statement.filterAria}>
        {FILTERS.map((option) => (
          <Chip
            tone={option.tone}
            href={`/statement?direction=${option.value}`}
            active={option.value === filter}
            track={option.track}
          >
            {t.statement.filters[option.value]}
          </Chip>
        ))}
      </div>

      {days.length === 0 ? (
        <EmptyState title={t.statement.emptyTitle} description={t.statement.emptyDescription} />
      ) : (
        days.map((day) => (
          <section class="m-statement-day">
            <h2 class="m-statement-day__label">{day.label}</h2>
            <ul class="m-transaction-list">
              {day.transactions.map((transaction) => (
                <TransactionItem transaction={transaction} />
              ))}
            </ul>
          </section>
        ))
      )}

      {nextPageHref ? (
        <Button href={nextPageHref} variant="secondary" block track="statement_load_more">
          {t.statement.loadMore}
        </Button>
      ) : null}
    </div>
  );
}
