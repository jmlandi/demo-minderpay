/**
 * What it is: Pix API controller (keys and transfers).
 * Why it exists: translates HTTP ⇄ PixKeyService/PixService, without business rules.
 * Used by: routes/api.routes.ts.
 */
import type { Context } from 'hono';
import { Money } from '../../domain/value-objects/Money.ts';
import type { PixKeyService } from '../../services/PixKeyService.ts';
import type { PixService } from '../../services/PixService.ts';
import type { PixTransferBody, RegisterPixKeyBody } from '../../validators/pix.validators.ts';
import { sendCreated, sendData } from './responses.ts';

const HTTP_NO_CONTENT = 204;

export class PixApiController {
  constructor(
    private readonly pixKeys: PixKeyService,
    private readonly pix: PixService,
  ) {}

  /** GET /accounts/:id/pix-keys */
  listKeys(c: Context, accountId: string) {
    return sendData(c, this.pixKeys.listByAccount(accountId));
  }

  /** POST /accounts/:id/pix-keys */
  registerKey(c: Context, accountId: string, body: RegisterPixKeyBody) {
    return sendCreated(c, this.pixKeys.register(accountId, body));
  }

  /** DELETE /pix-keys/:id */
  removeKey(c: Context, id: string) {
    this.pixKeys.remove(id);
    return c.body(null, HTTP_NO_CONTENT);
  }

  /** POST /pix/transfers — requires the Idempotency-Key header. */
  transfer(c: Context, body: PixTransferBody, idempotencyKey: string) {
    const transaction = this.pix.transfer({
      fromAccountId: body.fromAccountId,
      pixKey: body.pixKey,
      amount: Money.fromCents(body.amountCents),
      description: body.description,
      idempotencyKey,
    });
    return sendCreated(c, transaction);
  }
}
