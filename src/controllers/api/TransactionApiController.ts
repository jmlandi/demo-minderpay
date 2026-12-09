/**
 * What it is: ledger API controller — list, detail, reversal, statement and deposit.
 * Why it exists: translates HTTP ⇄ TransactionService/LedgerService, without business rules.
 *   There's no PUT or DELETE for transactions: the ledger is immutable.
 * Used by: routes/api.routes.ts.
 */
import type { Context } from 'hono';
import { Money } from '../../domain/value-objects/Money.ts';
import type { LedgerService } from '../../services/LedgerService.ts';
import type { TransactionService } from '../../services/TransactionService.ts';
import type {
  DepositBody,
  ListTransactionsQueryInput,
  StatementQueryInput,
} from '../../validators/transaction.validators.ts';
import { sendCreated, sendData, sendPage } from './responses.ts';

export class TransactionApiController {
  constructor(
    private readonly transactions: TransactionService,
    private readonly ledger: LedgerService,
  ) {}

  /** GET /transactions?accountId&type&category&direction&from&to&page&limit */
  list(c: Context, query: ListTransactionsQueryInput) {
    const { page, limit, ...filter } = query;
    return sendPage(c, this.transactions.list(filter, { page, limit }), { page, limit });
  }

  /** GET /transactions/:id */
  get(c: Context, id: string) {
    return sendData(c, this.transactions.getById(id));
  }

  /** POST /transactions/:id/reversal — creates a reversal (new transaction), never changes the original. */
  reverse(c: Context, id: string, idempotencyKey: string) {
    return sendCreated(c, this.ledger.reverse(id, idempotencyKey));
  }

  /** GET /accounts/:id/statement */
  statement(c: Context, accountId: string, query: StatementQueryInput) {
    const { page, limit, ...filter } = query;
    return sendPage(c, this.transactions.statement(accountId, filter, { page, limit }), { page, limit });
  }

  /** POST /accounts/:id/deposits — simulated deposit to add balance in development. */
  deposit(c: Context, accountId: string, body: DepositBody, idempotencyKey: string) {
    const transaction = this.ledger.deposit(accountId, Money.fromCents(body.amountCents), body.description, idempotencyKey);
    return sendCreated(c, transaction);
  }
}
