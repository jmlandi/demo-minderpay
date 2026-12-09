/**
 * What it is: Transaction entity — one line of the ledger (statement).
 * Why it exists: the ledger is like a bank statement: only new lines are written, nothing is ever deleted.
 *   That's why this class has no method that changes its data. Made a mistake? Make a reversal (REVERSAL).
 *   Each entry has a `kind` (income or expense kind: SALARY, RENT, SALE...) — the screens use it
 *   to show the name in the chosen language. The `description` keeps only the free-text detail (Pix message,
 *   item sold), which is user data and is not translated.
 * Used by: LedgerService (creates), TransactionService (reads) and the summary agent.
 */
import { randomUUID } from 'node:crypto';
import {
  DEFAULT_KIND_BY_TYPE,
  kindMatchesDirection,
  type TransactionCategory,
  type TransactionDirection,
  type TransactionKind,
  type TransactionStatus,
  type TransactionType,
} from '../enums.ts';
import { ValidationError } from '../errors.ts';
import type { Money } from '../value-objects/Money.ts';

/** Types that can be reversed directly. The others have their own flow (e.g., charge refund). */
const REVERSIBLE_TYPES: readonly TransactionType[] = ['DEPOSIT', 'PIX_OUT', 'CARD_PURCHASE'];

export interface TransactionProps {
  id: string;
  accountId: string;
  type: TransactionType;
  kind: TransactionKind;
  direction: TransactionDirection;
  amount: Money;
  balanceAfter: Money;
  status: TransactionStatus;
  category: TransactionCategory;
  description: string;
  counterpartyName: string | null;
  idempotencyKey: string | null;
  relatedTransactionId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Data to record an entry. `balanceAfter` is calculated by LedgerService. */
export interface NewTransactionInput {
  accountId: string;
  type: TransactionType;
  /** Income/expense kind; without it, the `type` default is used (e.g., PIX_OUT → PIX_SENT). */
  kind?: TransactionKind;
  direction: TransactionDirection;
  amount: Money;
  balanceAfter: Money;
  category: TransactionCategory;
  /** Free-text detail (can be empty). */
  description: string;
  counterpartyName?: string | null;
  idempotencyKey?: string | null;
  relatedTransactionId?: string | null;
  /** Entry date; only the seed sets it (to create history in the past). */
  occurredAt?: string;
}

export interface TransactionJson {
  id: string;
  accountId: string;
  type: TransactionType;
  kind: TransactionKind;
  direction: TransactionDirection;
  amountCents: number;
  balanceAfterCents: number;
  status: TransactionStatus;
  category: TransactionCategory;
  description: string;
  counterpartyName: string | null;
  idempotencyKey: string | null;
  relatedTransactionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export class Transaction {
  private constructor(private readonly props: TransactionProps) {}

  /** Creates a new entry, already completed (in the demo everything settles immediately). */
  static create(input: NewTransactionInput): Transaction {
    const timestamp = input.occurredAt ?? new Date().toISOString();
    const kind = input.kind ?? DEFAULT_KIND_BY_TYPE[input.type];
    if (!kindMatchesDirection(kind, input.direction)) {
      throw new ValidationError('KIND_DIRECTION_MISMATCH', `Tipo ${kind} não combina com a direção ${input.direction}.`);
    }
    return new Transaction({
      id: randomUUID(),
      accountId: input.accountId,
      type: input.type,
      kind,
      direction: input.direction,
      amount: input.amount,
      balanceAfter: input.balanceAfter,
      status: 'COMPLETED',
      category: input.category,
      description: input.description,
      counterpartyName: input.counterpartyName ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      relatedTransactionId: input.relatedTransactionId ?? null,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  /** Rebuilds an entry read from the database. */
  static restore(props: TransactionProps): Transaction {
    return new Transaction(props);
  }

  get id(): string {
    return this.props.id;
  }
  get accountId(): string {
    return this.props.accountId;
  }
  get type(): TransactionType {
    return this.props.type;
  }
  get kind(): TransactionKind {
    return this.props.kind;
  }
  get direction(): TransactionDirection {
    return this.props.direction;
  }
  get amount(): Money {
    return this.props.amount;
  }
  get balanceAfter(): Money {
    return this.props.balanceAfter;
  }
  get status(): TransactionStatus {
    return this.props.status;
  }
  get category(): TransactionCategory {
    return this.props.category;
  }
  get description(): string {
    return this.props.description;
  }
  get counterpartyName(): string | null {
    return this.props.counterpartyName;
  }
  get idempotencyKey(): string | null {
    return this.props.idempotencyKey;
  }
  get relatedTransactionId(): string | null {
    return this.props.relatedTransactionId;
  }
  get createdAt(): string {
    return this.props.createdAt;
  }
  get updatedAt(): string {
    return this.props.updatedAt;
  }

  /** Can it be reversed? Only allowed types, completed and not reversed yet. */
  isReversible(): boolean {
    return REVERSIBLE_TYPES.includes(this.props.type) && this.props.status === 'COMPLETED';
  }

  /** Opposite direction — used to build the reversal (credit becomes debit and vice versa). */
  oppositeDirection(): TransactionDirection {
    return this.props.direction === 'CREDIT' ? 'DEBIT' : 'CREDIT';
  }

  toJSON(): TransactionJson {
    const { amount, balanceAfter, ...rest } = this.props;
    return { ...rest, amountCents: amount.cents, balanceAfterCents: balanceAfter.cents };
  }
}
