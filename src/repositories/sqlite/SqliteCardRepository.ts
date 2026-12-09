/**
 * What it is: card and card-purchase repositories, in SQLite.
 * Why it exists: isolates the SQL; the rest of the app doesn't know the database is SQLite.
 * Used by: CardService (via ICardRepository and ICardPurchaseRepository).
 */
import type { DatabaseConnection } from '../../database/connection.ts';
import { Card } from '../../domain/entities/Card.ts';
import { CardPurchase } from '../../domain/entities/CardPurchase.ts';
import type { CardBrand, CardKind, CardStatus, TransactionCategory } from '../../domain/enums.ts';
import { Money } from '../../domain/value-objects/Money.ts';
import type { CardFilter, ICardPurchaseRepository, ICardRepository } from '../interfaces/ICardRepository.ts';
import { offsetOf, type Page, type PageRequest } from '../interfaces/Pagination.ts';

interface CardRow {
  id: string;
  account_id: string;
  kind: CardKind;
  is_virtual: 0 | 1; // SQLite has no boolean: 0 = false, 1 = true
  brand: CardBrand;
  last4: string;
  holder_name: string;
  limit_cents: number | null;
  used_cents: number;
  status: CardStatus;
  created_at: string;
  updated_at: string;
}

interface CardPurchaseRow {
  id: string;
  card_id: string;
  amount_cents: number;
  installments: number;
  merchant_name: string;
  category: TransactionCategory;
  transaction_id: string | null;
  idempotency_key: string;
  created_at: string;
}

export class SqliteCardRepository implements ICardRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Finds a card by id. */
  findById(id: string): Card | null {
    const row = this.db.prepare('SELECT * FROM cards WHERE id = ?').get(id) as CardRow | undefined;
    return row ? toCard(row) : null;
  }

  /** Paginated list, with an optional account filter. */
  list(filter: CardFilter, page: PageRequest): Page<Card> {
    const where = 'WHERE (@accountId IS NULL OR account_id = @accountId)';
    const accountId = filter.accountId ?? null;
    const rows = this.db
      .prepare(`SELECT * FROM cards ${where} ORDER BY created_at ASC LIMIT @limit OFFSET @offset`)
      .all({ accountId, limit: page.limit, offset: offsetOf(page) }) as CardRow[];
    const total = this.db.prepare(`SELECT COUNT(*) FROM cards ${where}`).pluck().get({ accountId }) as number;
    return { items: rows.map(toCard), total };
  }

  /** Stores a new card. */
  insert(card: Card): void {
    this.db
      .prepare(
        `INSERT INTO cards (id, account_id, kind, is_virtual, brand, last4, holder_name, limit_cents, used_cents,
           status, created_at, updated_at)
         VALUES (@id, @account_id, @kind, @is_virtual, @brand, @last4, @holder_name, @limit_cents, @used_cents,
           @status, @created_at, @updated_at)`,
      )
      .run(toCardRow(card));
  }

  /** Saves status, limit and usage. */
  update(card: Card): void {
    this.db
      .prepare(
        `UPDATE cards SET status = @status, limit_cents = @limit_cents, used_cents = @used_cents,
           updated_at = @updated_at WHERE id = @id`,
      )
      .run(toCardRow(card));
  }
}

export class SqliteCardPurchaseRepository implements ICardPurchaseRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Finds a purchase by Idempotency-Key (so it isn't duplicated). */
  findByIdempotencyKey(key: string): CardPurchase | null {
    const row = this.db.prepare('SELECT * FROM card_purchases WHERE idempotency_key = ?').get(key) as
      | CardPurchaseRow
      | undefined;
    return row ? toPurchase(row) : null;
  }

  /** Purchases of a card, most recent first. */
  listByCard(cardId: string): CardPurchase[] {
    const rows = this.db
      .prepare('SELECT * FROM card_purchases WHERE card_id = ? ORDER BY created_at DESC')
      .all(cardId) as CardPurchaseRow[];
    return rows.map(toPurchase);
  }

  /** Records a purchase. */
  insert(purchase: CardPurchase): void {
    this.db
      .prepare(
        `INSERT INTO card_purchases (id, card_id, amount_cents, installments, merchant_name, category,
           transaction_id, idempotency_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        purchase.id,
        purchase.cardId,
        purchase.amount.cents,
        purchase.installments,
        purchase.merchantName,
        purchase.category,
        purchase.transactionId,
        purchase.idempotencyKey,
        purchase.createdAt,
      );
  }
}

function toCard(row: CardRow): Card {
  return Card.restore({
    id: row.id,
    accountId: row.account_id,
    kind: row.kind,
    isVirtual: row.is_virtual === 1,
    brand: row.brand,
    last4: row.last4,
    holderName: row.holder_name,
    limit: row.limit_cents === null ? null : Money.fromCents(row.limit_cents),
    used: Money.fromCents(row.used_cents),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function toCardRow(card: Card): CardRow {
  return {
    id: card.id,
    account_id: card.accountId,
    kind: card.kind,
    is_virtual: card.isVirtual ? 1 : 0,
    brand: card.brand,
    last4: card.last4,
    holder_name: card.holderName,
    limit_cents: card.limit?.cents ?? null,
    used_cents: card.used.cents,
    status: card.status,
    created_at: card.createdAt,
    updated_at: card.updatedAt,
  };
}

function toPurchase(row: CardPurchaseRow): CardPurchase {
  return CardPurchase.restore({
    id: row.id,
    cardId: row.card_id,
    amount: Money.fromCents(row.amount_cents),
    installments: row.installments,
    merchantName: row.merchant_name,
    category: row.category,
    transactionId: row.transaction_id,
    idempotencyKey: row.idempotency_key,
    createdAt: row.created_at,
  });
}
