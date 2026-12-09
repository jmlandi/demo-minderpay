/**
 * What it is: one statement line (avatar with initial, who/what, kind + time, amount).
 * Why it exists: the same item shows up on Home and Statement. The income/expense kind (`kind`) shows up
 *   translated; when the title is who paid/received, the kind goes to the line below.
 * Used by: HomePage and StatementPage.
 */
import type { TransactionJson } from '../../domain/entities/Transaction.ts';
import { transactionTitle } from '../../i18n/transactions.ts';
import { useI18n } from '../useI18n.ts';
import { Money } from './Money.tsx';

export interface TransactionItemProps {
  transaction: TransactionJson;
}

/** Statement item. Reversed ones show struck through. */
export function TransactionItem({ transaction }: TransactionItemProps) {
  const { t, fmt } = useI18n();
  const title = transactionTitle(t, transaction);
  const isReversed = transaction.status === 'REVERSED';
  const directionClass = transaction.direction === 'CREDIT' ? 'm-transaction--in' : 'm-transaction--out';
  return (
    <li class={`m-transaction ${directionClass}${isReversed ? ' m-transaction--reversed' : ''}`}>
      <span class="m-transaction__avatar" aria-hidden="true">
        {title.charAt(0).toUpperCase()}
      </span>
      <span class="m-transaction__body">
        <span class="m-transaction__title">{title}</span>
        <span class="m-transaction__meta">
          {transaction.counterpartyName ? `${t.labels.transactionKinds[transaction.kind]} · ` : ''}{t.labels.categories[transaction.category]} ·{' '}
          {fmt.time(transaction.createdAt)}
          {isReversed ? ` · ${t.transaction.reversed}` : ''}
        </span>
      </span>
      <Money cents={transaction.amountCents} direction={transaction.direction} />
    </li>
  );
}
