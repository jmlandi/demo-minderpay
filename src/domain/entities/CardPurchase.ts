/**
 * What it is: record of a purchase made with a card (simulated).
 * Why it exists: with debit, the purchase becomes a ledger transaction; with credit, it only uses the limit.
 *   This record covers both cases and keeps the Idempotency-Key (so the purchase is not duplicated).
 * Used by: CardService.
 */
import { randomUUID } from 'node:crypto';
import type { TransactionCategory } from '../enums.ts';
import type { Money } from '../value-objects/Money.ts';

export interface CardPurchaseProps {
  id: string;
  cardId: string;
  amount: Money;
  installments: number;
  merchantName: string;
  category: TransactionCategory;
  /** Ledger transaction (debit only). */
  transactionId: string | null;
  idempotencyKey: string;
  createdAt: string;
}

export interface CardPurchaseJson extends Omit<CardPurchaseProps, 'amount'> {
  amountCents: number;
}

export class CardPurchase {
  private constructor(private readonly props: CardPurchaseProps) {}

  /** Records a new purchase (immutable, like the ledger). */
  static record(input: Omit<CardPurchaseProps, 'id' | 'createdAt'>): CardPurchase {
    return new CardPurchase({ ...input, id: randomUUID(), createdAt: new Date().toISOString() });
  }

  /** Rebuilds a purchase read from the database. */
  static restore(props: CardPurchaseProps): CardPurchase {
    return new CardPurchase(props);
  }

  get id(): string {
    return this.props.id;
  }
  get cardId(): string {
    return this.props.cardId;
  }
  get amount(): Money {
    return this.props.amount;
  }
  get installments(): number {
    return this.props.installments;
  }
  get merchantName(): string {
    return this.props.merchantName;
  }
  get category(): TransactionCategory {
    return this.props.category;
  }
  get transactionId(): string | null {
    return this.props.transactionId;
  }
  get idempotencyKey(): string {
    return this.props.idempotencyKey;
  }
  get createdAt(): string {
    return this.props.createdAt;
  }

  toJSON(): CardPurchaseJson {
    const { amount, ...rest } = this.props;
    return { ...rest, amountCents: amount.cents };
  }
}
