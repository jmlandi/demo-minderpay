/**
 * What it is: how an entry is "called" on screen and by the agent, in the chosen language.
 * Why it exists: the name comes from the income/expense kind (`kind`), translated by the dictionary; the `description`
 *   is just the free-text detail (item sold, message), which isn't translated. A single place builds this title,
 *   so the statement, the home screen and the agents say the same thing.
 * Used by: TransactionItem (screens), MockChatLlmClient and the agent tools.
 */
import type { TransactionKind } from '../domain/enums.ts';
import type { Messages } from './messages/pt-BR.ts';

export interface TitledTransaction {
  kind: TransactionKind;
  description: string;
  counterpartyName: string | null;
}

/** "Aluguel", "Venda: Bolo de fubá" / "Rent", "Sale: Bolo de fubá". */
export function kindLabel(t: Messages, transaction: Omit<TitledTransaction, 'counterpartyName'>): string {
  const label = t.labels.transactionKinds[transaction.kind];
  const detail = transaction.description.trim();
  return detail ? `${label}: ${detail}` : label;
}

/** Title in the list: who paid/received, when available; otherwise, the kind (with the detail). */
export function transactionTitle(t: Messages, transaction: TitledTransaction): string {
  return transaction.counterpartyName ?? kindLabel(t, transaction);
}
