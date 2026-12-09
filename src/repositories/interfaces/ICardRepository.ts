/**
 * What it is: contracts of the card and card-purchase repositories.
 * Why it exists: CardService depends on these contracts, not on SQLite.
 * Used by: CardService; implemented in sqlite/ and in the test fakes.
 */
import type { Card } from '../../domain/entities/Card.ts';
import type { CardPurchase } from '../../domain/entities/CardPurchase.ts';
import type { Page, PageRequest } from './Pagination.ts';

export interface CardFilter {
  accountId?: string;
}

export interface ICardRepository {
  findById(id: string): Card | null;
  list(filter: CardFilter, page: PageRequest): Page<Card>;
  insert(card: Card): void;
  update(card: Card): void;
}

/** Purchases are only inserted and read (like the ledger). */
export interface ICardPurchaseRepository {
  findByIdempotencyKey(key: string): CardPurchase | null;
  listByCard(cardId: string): CardPurchase[];
  insert(purchase: CardPurchase): void;
}
