/**
 * What it is: card API controller.
 * Why it exists: translates HTTP ⇄ CardService, without business rules.
 * Used by: routes/api.routes.ts.
 */
import type { Context } from 'hono';
import { Money } from '../../domain/value-objects/Money.ts';
import type { CardService } from '../../services/CardService.ts';
import type { IssueCardBody, ListCardsQuery, PurchaseBody, UpdateCardBody } from '../../validators/card.validators.ts';
import { sendCreated, sendData, sendPage } from './responses.ts';

export class CardApiController {
  constructor(private readonly cards: CardService) {}

  /** GET /cards?accountId */
  list(c: Context, query: ListCardsQuery) {
    const { accountId, ...page } = query;
    return sendPage(c, this.cards.list({ accountId }, page), page);
  }

  /** GET /cards/:id */
  get(c: Context, id: string) {
    return sendData(c, this.cards.getById(id));
  }

  /** POST /cards — issues a card. */
  create(c: Context, body: IssueCardBody) {
    return sendCreated(c, this.cards.issue(body));
  }

  /** PATCH /cards/:id — status and/or limit. */
  update(c: Context, id: string, body: UpdateCardBody) {
    return sendData(c, this.cards.update(id, body));
  }

  /** DELETE /cards/:id — cancels and returns the final state. */
  delete(c: Context, id: string) {
    return sendData(c, this.cards.cancel(id));
  }

  /** GET /cards/:id/purchases */
  listPurchases(c: Context, id: string) {
    return sendData(c, this.cards.listPurchases(id));
  }

  /** POST /cards/:id/purchases — simulates a purchase (requires Idempotency-Key). */
  purchase(c: Context, id: string, body: PurchaseBody, idempotencyKey: string) {
    const purchase = this.cards.purchase(
      id,
      {
        amount: Money.fromCents(body.amountCents),
        merchantName: body.merchantName,
        category: body.category,
        installments: body.installments,
      },
      idempotencyKey,
    );
    return sendCreated(c, purchase);
  }
}
