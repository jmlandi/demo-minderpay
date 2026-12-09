/**
 * What it is: Card entity (debit or credit, physical or virtual).
 * Why it exists: card rules — block/unblock, cancel, credit limit.
 *   SECURITY: we never store the full number or the CVV. The demo only generates the last 4 digits.
 * Used by: CardService.
 */
import { randomInt, randomUUID } from 'node:crypto';
import type { CardBrand, CardKind, CardStatus } from '../enums.ts';
import { BusinessRuleError, ValidationError } from '../errors.ts';
import { Money } from '../value-objects/Money.ts';

const LAST4_UPPER_BOUND = 10_000; // generates 0000 to 9999

export interface CardProps {
  id: string;
  accountId: string;
  kind: CardKind;
  isVirtual: boolean;
  brand: CardBrand;
  last4: string;
  holderName: string;
  /** Total limit (credit only; null for debit). */
  limit: Money | null;
  /** How much of the limit has been used (only makes sense for credit). */
  used: Money;
  status: CardStatus;
  createdAt: string;
  updatedAt: string;
}

export interface IssueCardInput {
  accountId: string;
  kind: CardKind;
  isVirtual: boolean;
  brand: CardBrand;
  holderName: string;
  limit?: Money;
}

export interface CardJson {
  id: string;
  accountId: string;
  kind: CardKind;
  isVirtual: boolean;
  brand: CardBrand;
  last4: string;
  holderName: string;
  limitCents: number | null;
  availableLimitCents: number | null;
  status: CardStatus;
  createdAt: string;
  updatedAt: string;
}

export class Card {
  private constructor(private props: CardProps) {}

  /** Issues a new card. Credit requires a limit; debit has no limit (it uses the balance). */
  static issue(input: IssueCardInput): Card {
    if (input.kind === 'CREDIT' && !input.limit) {
      throw new ValidationError('CREDIT_CARD_NEEDS_LIMIT', 'Cartão de crédito precisa de limite.');
    }
    const now = new Date().toISOString();
    return new Card({
      id: randomUUID(),
      accountId: input.accountId,
      kind: input.kind,
      isVirtual: input.isVirtual,
      brand: input.brand,
      last4: String(randomInt(LAST4_UPPER_BOUND)).padStart(4, '0'),
      holderName: input.holderName.toUpperCase(),
      limit: input.kind === 'CREDIT' ? (input.limit ?? null) : null,
      used: Money.zero(),
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });
  }

  /** Rebuilds a card read from the database. */
  static restore(props: CardProps): Card {
    return new Card(props);
  }

  get id(): string {
    return this.props.id;
  }
  get accountId(): string {
    return this.props.accountId;
  }
  get kind(): CardKind {
    return this.props.kind;
  }
  get isVirtual(): boolean {
    return this.props.isVirtual;
  }
  get brand(): CardBrand {
    return this.props.brand;
  }
  get last4(): string {
    return this.props.last4;
  }
  get holderName(): string {
    return this.props.holderName;
  }
  get limit(): Money | null {
    return this.props.limit;
  }
  get used(): Money {
    return this.props.used;
  }
  get status(): CardStatus {
    return this.props.status;
  }
  get createdAt(): string {
    return this.props.createdAt;
  }
  get updatedAt(): string {
    return this.props.updatedAt;
  }

  /** Limit still available (credit). For debit, null — the account balance is what counts. */
  availableLimit(): Money | null {
    return this.props.limit ? this.props.limit.subtract(this.props.used) : null;
  }

  /** Temporary block (e.g., I lost the card, but I might find it). */
  block(): void {
    this.ensureNotCanceled();
    this.update({ status: 'BLOCKED' });
  }

  /** Unblocks. */
  activate(): void {
    this.ensureNotCanceled();
    this.update({ status: 'ACTIVE' });
  }

  /** Permanent cancellation. */
  cancel(): void {
    this.ensureNotCanceled();
    this.update({ status: 'CANCELED' });
  }

  /** Changes the credit limit; it can't go below what has already been used. */
  changeLimit(newLimit: Money): void {
    this.ensureNotCanceled();
    if (this.props.kind !== 'CREDIT') {
      throw new BusinessRuleError('CARD_HAS_NO_LIMIT', 'Só cartões de crédito têm limite.');
    }
    if (newLimit.isLessThan(this.props.used)) {
      throw new BusinessRuleError('LIMIT_BELOW_USAGE', 'O novo limite é menor do que o valor já utilizado.');
    }
    this.update({ limit: newLimit });
  }

  /** Makes sure the card can be used for a purchase right now. */
  ensureCanPurchase(): void {
    if (this.props.status !== 'ACTIVE') {
      throw new BusinessRuleError('CARD_NOT_ACTIVE', 'O cartão precisa estar ativo para comprar.');
    }
  }

  /** Credit purchase: uses the limit (the demo has no card bill). */
  consumeLimit(amount: Money): void {
    this.ensureCanPurchase();
    const available = this.availableLimit();
    if (!available || available.isLessThan(amount)) {
      throw new BusinessRuleError('CREDIT_LIMIT_EXCEEDED', 'Limite de crédito insuficiente.');
    }
    this.update({ used: this.props.used.add(amount) });
  }

  toJSON(): CardJson {
    const { limit, used, ...rest } = this.props;
    return {
      ...rest,
      limitCents: limit?.cents ?? null,
      availableLimitCents: this.availableLimit()?.cents ?? null,
    };
  }

  private ensureNotCanceled(): void {
    if (this.props.status === 'CANCELED') {
      throw new BusinessRuleError('CARD_CANCELED', 'Este cartão está cancelado.');
    }
  }

  private update(changes: Partial<CardProps>): void {
    this.props = { ...this.props, ...changes, updatedAt: new Date().toISOString() };
  }
}
