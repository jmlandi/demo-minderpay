/**
 * What it is: in-memory card, purchase and charge repositories, for tests.
 * Used by: unit tests of CardService and ChargeService.
 */
import type { Card } from '../../src/domain/entities/Card.ts';
import type { CardPurchase } from '../../src/domain/entities/CardPurchase.ts';
import type { Charge } from '../../src/domain/entities/Charge.ts';
import type {
  CardFilter,
  ICardPurchaseRepository,
  ICardRepository,
} from '../../src/repositories/interfaces/ICardRepository.ts';
import type { ChargeFilter, IChargeRepository } from '../../src/repositories/interfaces/IChargeRepository.ts';
import { offsetOf, type Page, type PageRequest } from '../../src/repositories/interfaces/Pagination.ts';

function paginate<T>(items: T[], page: PageRequest): Page<T> {
  return { items: items.slice(offsetOf(page), offsetOf(page) + page.limit), total: items.length };
}

export class InMemoryCardRepository implements ICardRepository {
  readonly items = new Map<string, Card>();

  findById(id: string): Card | null {
    return this.items.get(id) ?? null;
  }

  list(filter: CardFilter, page: PageRequest): Page<Card> {
    return paginate([...this.items.values()].filter((c) => !filter.accountId || c.accountId === filter.accountId), page);
  }

  insert(card: Card): void {
    this.items.set(card.id, card);
  }

  update(card: Card): void {
    this.items.set(card.id, card);
  }
}

export class InMemoryCardPurchaseRepository implements ICardPurchaseRepository {
  readonly items: CardPurchase[] = [];

  findByIdempotencyKey(key: string): CardPurchase | null {
    return this.items.find((purchase) => purchase.idempotencyKey === key) ?? null;
  }

  listByCard(cardId: string): CardPurchase[] {
    return this.items.filter((purchase) => purchase.cardId === cardId);
  }

  insert(purchase: CardPurchase): void {
    this.items.push(purchase);
  }
}

export class InMemoryChargeRepository implements IChargeRepository {
  readonly items = new Map<string, Charge>();

  findById(id: string): Charge | null {
    return this.items.get(id) ?? null;
  }

  list(filter: ChargeFilter, page: PageRequest): Page<Charge> {
    const matching = [...this.items.values()]
      .filter((c) => !filter.accountId || c.accountId === filter.accountId)
      .filter((c) => !filter.status || c.status === filter.status);
    return paginate(matching, page);
  }

  insert(charge: Charge): void {
    this.items.set(charge.id, charge);
  }

  update(charge: Charge): void {
    this.items.set(charge.id, charge);
  }
}
