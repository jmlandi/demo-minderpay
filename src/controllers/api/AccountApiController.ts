/**
 * What it is: account API controller.
 * Why it exists: translates HTTP ⇄ AccountService, without business rules.
 * Used by: routes/api.routes.ts.
 */
import type { Context } from 'hono';
import type { AccountService } from '../../services/AccountService.ts';
import type {
  CreateAccountBody,
  ListAccountsQuery,
  UpdateAccountBody,
} from '../../validators/account.validators.ts';
import { sendCreated, sendData, sendPage } from './responses.ts';

export class AccountApiController {
  constructor(private readonly accounts: AccountService) {}

  /** GET /accounts?customerId&page&limit */
  list(c: Context, query: ListAccountsQuery) {
    const { customerId, ...page } = query;
    return sendPage(c, this.accounts.list({ customerId }, page), page);
  }

  /** GET /accounts/:id */
  get(c: Context, id: string) {
    return sendData(c, this.accounts.getById(id));
  }

  /** POST /accounts — opens an account for the customer. */
  create(c: Context, body: CreateAccountBody) {
    return sendCreated(c, this.accounts.open(body.customerId));
  }

  /** PATCH /accounts/:id — block/unblock. */
  update(c: Context, id: string, body: UpdateAccountBody) {
    return sendData(c, this.accounts.changeStatus(id, body.status));
  }

  /** DELETE /accounts/:id — closes the account (requires a zero balance) and returns the final state. */
  delete(c: Context, id: string) {
    return sendData(c, this.accounts.close(id));
  }

  /** GET /accounts/:id/balance */
  balance(c: Context, id: string) {
    return sendData(c, this.accounts.getBalance(id));
  }
}
