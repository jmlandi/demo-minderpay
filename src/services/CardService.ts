/**
 * What it is: card rules — issue, block, change limit, cancel and simulate purchases.
 * Why it exists: orchestrates card + account + ledger. With debit the purchase comes out of the balance (via LedgerService);
 *   with credit it only uses the limit (the demo doesn't generate a card bill).
 * Used by: card controllers (API and screen).
 */
import type { IAnalyticsTracker } from '../analytics/IAnalyticsTracker.ts';
import { Card } from '../domain/entities/Card.ts';
import { CardPurchase } from '../domain/entities/CardPurchase.ts';
import { type CardBrand, type CardKind, MIN_INSTALLMENTS, type TransactionCategory } from '../domain/enums.ts';
import {
  BusinessRuleError,
  IdempotencyKeyReusedError,
  NotFoundError,
  ValidationError,
} from '../domain/errors.ts';
import { Money } from '../domain/value-objects/Money.ts';
import type { IAccountRepository } from '../repositories/interfaces/IAccountRepository.ts';
import type {
  CardFilter,
  ICardPurchaseRepository,
  ICardRepository,
} from '../repositories/interfaces/ICardRepository.ts';
import type { ICustomerRepository } from '../repositories/interfaces/ICustomerRepository.ts';
import type { IUnitOfWork } from '../repositories/interfaces/IUnitOfWork.ts';
import type { Page, PageRequest } from '../repositories/interfaces/Pagination.ts';
import type { LedgerService } from './LedgerService.ts';

export interface IssueCardRequest {
  accountId: string;
  kind: CardKind;
  isVirtual: boolean;
  brand: CardBrand;
  limitCents?: number;
}

export interface UpdateCardRequest {
  status?: 'ACTIVE' | 'BLOCKED';
  limitCents?: number;
}

export interface PurchaseRequest {
  amount: Money;
  merchantName: string;
  category: TransactionCategory;
  installments: number;
}

export class CardService {
  constructor(
    private readonly cards: ICardRepository,
    private readonly purchases: ICardPurchaseRepository,
    private readonly accounts: IAccountRepository,
    private readonly customers: ICustomerRepository,
    private readonly ledger: LedgerService,
    private readonly unitOfWork: IUnitOfWork,
    private readonly analytics: IAnalyticsTracker,
  ) {}

  /** Lists cards (optional account filter). */
  list(filter: CardFilter, page: PageRequest): Page<Card> {
    return this.cards.list(filter, page);
  }

  /** Finds a card or throws NotFoundError. */
  getById(id: string): Card {
    const card = this.cards.findById(id);
    if (!card) throw new NotFoundError('Cartão', id);
    return card;
  }

  /** Issues a card for an open account; the printed name is the account holder's. */
  issue(request: IssueCardRequest): Card {
    const account = this.accounts.findById(request.accountId);
    if (!account) throw new NotFoundError('Conta', request.accountId);
    if (!account.isOpen()) throw new BusinessRuleError('ACCOUNT_CLOSED', 'Esta conta está encerrada.');
    const customer = this.customers.findById(account.customerId);
    if (!customer) throw new NotFoundError('Cliente', account.customerId);

    const card = Card.issue({
      accountId: account.id,
      kind: request.kind,
      isVirtual: request.isVirtual,
      brand: request.brand,
      holderName: customer.name,
      limit: request.limitCents === undefined ? undefined : Money.fromCents(request.limitCents),
    });
    this.cards.insert(card);
    this.analytics.track('card_issued', {
      accountId: card.accountId,
      cardId: card.id,
      cardKind: card.kind,
      isVirtual: card.isVirtual,
    });
    return card;
  }

  /** Blocks/unblocks and/or changes the limit. */
  update(id: string, request: UpdateCardRequest): Card {
    const card = this.getById(id);
    if (request.status === 'BLOCKED') card.block();
    if (request.status === 'ACTIVE') card.activate();
    if (request.limitCents !== undefined) card.changeLimit(Money.fromCents(request.limitCents));
    this.cards.update(card);
    if (request.status) this.trackStatus(card);
    if (request.limitCents !== undefined) {
      this.analytics.track('card_limit_changed', {
        accountId: card.accountId,
        cardId: card.id,
        limitCents: request.limitCents,
      });
    }
    return card;
  }

  /** Cancels the card for good ("delete" = cancel; the history stays). */
  cancel(id: string): Card {
    const card = this.getById(id);
    card.cancel();
    this.cards.update(card);
    this.trackStatus(card);
    return card;
  }

  /** Purchases already made with the card. */
  listPurchases(cardId: string): CardPurchase[] {
    this.getById(cardId);
    return this.purchases.listByCard(cardId);
  }

  /**
   * Simulates a purchase. Idempotent by Idempotency-Key.
   * Debit: debits the account in the ledger. Credit: uses the limit. All in one atomic operation.
   * Both need an active card on an active account.
   */
  purchase(cardId: string, request: PurchaseRequest, idempotencyKey: string): CardPurchase {
    const replay = this.purchases.findByIdempotencyKey(idempotencyKey);
    if (replay) {
      const sameRequest = replay.cardId === cardId && replay.amount.equals(request.amount);
      if (!sameRequest) throw new IdempotencyKeyReusedError();
      return replay;
    }

    const card = this.getById(cardId);
    card.ensureCanPurchase();
    const account = this.accounts.findById(card.accountId);
    if (!account) throw new NotFoundError('Conta', card.accountId);
    account.ensureActive();
    if (card.kind === 'DEBIT' && request.installments > MIN_INSTALLMENTS) {
      throw new ValidationError('DEBIT_NOT_INSTALLABLE', 'Compras no débito não podem ser parceladas.');
    }

    const purchase = this.unitOfWork.run(() => {
      const transactionId = card.kind === 'DEBIT' ? this.debitAccount(card, request, idempotencyKey) : null;
      if (card.kind === 'CREDIT') {
        card.consumeLimit(request.amount);
        this.cards.update(card);
      }
      const recorded = CardPurchase.record({
        cardId: card.id,
        amount: request.amount,
        installments: request.installments,
        merchantName: request.merchantName,
        category: request.category,
        transactionId,
        idempotencyKey,
      });
      this.purchases.insert(recorded);
      return recorded;
    });

    this.analytics.track('card_purchase_made', {
      accountId: card.accountId,
      cardId: card.id,
      cardKind: card.kind,
      amountCents: request.amount.cents,
      installments: request.installments,
      category: request.category,
    });
    return purchase;
  }

  private trackStatus(card: Card): void {
    this.analytics.track('card_status_changed', { accountId: card.accountId, cardId: card.id, status: card.status });
  }

  /** Debit: the purchase becomes a statement line and comes out of the balance. Returns the transaction id. */
  private debitAccount(card: Card, request: PurchaseRequest, idempotencyKey: string): string {
    const transaction = this.ledger.record({
      accountId: card.accountId,
      type: 'CARD_PURCHASE',
      direction: 'DEBIT',
      amount: request.amount,
      category: request.category,
      kind: 'CARD_PURCHASE',
      description: `•••• ${card.last4}`,
      counterpartyName: request.merchantName,
      idempotencyKey,
    });
    return transaction.id;
  }
}
