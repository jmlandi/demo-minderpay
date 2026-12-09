/**
 * What it is: charge API controller.
 * Why it exists: translates HTTP ⇄ ChargeService, without business rules.
 * Used by: routes/api.routes.ts.
 */
import type { Context } from 'hono';
import type { ChargeService } from '../../services/ChargeService.ts';
import type {
  CreateChargeBody,
  ListChargesQuery,
  UpdateChargeBody,
} from '../../validators/charge.validators.ts';
import { sendCreated, sendData, sendPage } from './responses.ts';

export class ChargeApiController {
  constructor(private readonly charges: ChargeService) {}

  /** GET /charges?accountId&status */
  list(c: Context, query: ListChargesQuery) {
    const { accountId, status, ...page } = query;
    return sendPage(c, this.charges.list({ accountId, status }, page), page);
  }

  /** GET /charges/:id */
  get(c: Context, id: string) {
    return sendData(c, this.charges.getById(id));
  }

  /** POST /charges — creates a pending charge, with fee and net already calculated. */
  create(c: Context, body: CreateChargeBody) {
    const { accountId, ...request } = body;
    return sendCreated(c, this.charges.create(accountId, request));
  }

  /** PATCH /charges/:id — pending charges only. */
  update(c: Context, id: string, body: UpdateChargeBody) {
    return sendData(c, this.charges.revise(id, body));
  }

  /** DELETE /charges/:id — cancels (pending only). */
  delete(c: Context, id: string) {
    return sendData(c, this.charges.cancel(id));
  }

  /** POST /charges/:id/pay — simulates the buyer's payment. */
  pay(c: Context, id: string, idempotencyKey: string) {
    return sendData(c, this.charges.pay(id, idempotencyKey));
  }

  /** POST /charges/:id/refund — returns the money to the buyer. */
  refund(c: Context, id: string, idempotencyKey: string) {
    return sendData(c, this.charges.refund(id, idempotencyKey));
  }
}
