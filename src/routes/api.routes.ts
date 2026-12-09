/**
 * What it is: map of the REST API routes (`/api/...`).
 * Why it exists: in a single place you can see every endpoint, which validation runs first
 *   and which controller method responds. Flow: Route → Controller → Service → Repository.
 * Used by: app.ts.
 */
import { Hono } from 'hono';
import type { ApiControllers } from '../container.ts';
import { balanceSummarySchema, statementChatSchema } from '../validators/agent.validators.ts';
import {
  createAccountSchema,
  listAccountsQuerySchema,
  updateAccountSchema,
} from '../validators/account.validators.ts';
import { issueCardSchema, listCardsQuerySchema, purchaseSchema, updateCardSchema } from '../validators/card.validators.ts';
import { createChargeSchema, listChargesQuerySchema, updateChargeSchema } from '../validators/charge.validators.ts';
import { idempotencyHeaderSchema, idParamSchema, paginationQuerySchema } from '../validators/common.ts';
import { createCustomerSchema, updateCustomerSchema } from '../validators/customer.validators.ts';
import { pixTransferSchema, registerPixKeySchema } from '../validators/pix.validators.ts';
import {
  depositSchema,
  listTransactionsQuerySchema,
  statementQuerySchema,
} from '../validators/transaction.validators.ts';
import { validate } from '../validators/validate.ts';

export function createApiRoutes(controllers: ApiControllers): Hono {
  const api = new Hono();
  const { health, customers, accounts, transactions, pix, cards, charges, agent } = controllers;
  // Reused validations: id in the URL and idempotency header.
  const withId = validate('param', idParamSchema);
  const withIdempotencyKey = validate('header', idempotencyHeaderSchema);

  api.get('/health', (c) => health.check(c));

  // Customers
  api.get('/customers', validate('query', paginationQuerySchema), (c) =>
    customers.list(c, c.req.valid('query')),
  );
  api.get('/customers/:id', withId, (c) =>
    customers.get(c, c.req.valid('param').id),
  );
  api.post('/customers', validate('json', createCustomerSchema), (c) =>
    customers.create(c, c.req.valid('json')),
  );
  api.patch('/customers/:id', withId, validate('json', updateCustomerSchema), (c) =>
    customers.update(c, c.req.valid('param').id, c.req.valid('json')),
  );
  api.delete('/customers/:id', withId, (c) =>
    customers.delete(c, c.req.valid('param').id),
  );

  // Accounts
  api.get('/accounts', validate('query', listAccountsQuerySchema), (c) =>
    accounts.list(c, c.req.valid('query')),
  );
  api.get('/accounts/:id', withId, (c) =>
    accounts.get(c, c.req.valid('param').id),
  );
  api.post('/accounts', validate('json', createAccountSchema), (c) =>
    accounts.create(c, c.req.valid('json')),
  );
  api.patch('/accounts/:id', withId, validate('json', updateAccountSchema), (c) =>
    accounts.update(c, c.req.valid('param').id, c.req.valid('json')),
  );
  api.delete('/accounts/:id', withId, (c) =>
    accounts.delete(c, c.req.valid('param').id),
  );
  api.get('/accounts/:id/balance', withId, (c) =>
    accounts.balance(c, c.req.valid('param').id),
  );

  api.get('/accounts/:id/statement', withId, validate('query', statementQuerySchema), (c) =>
    transactions.statement(c, c.req.valid('param').id, c.req.valid('query')),
  );
  api.post('/accounts/:id/deposits', withId, withIdempotencyKey, validate('json', depositSchema), (c) =>
    transactions.deposit(c, c.req.valid('param').id, c.req.valid('json'), c.req.valid('header')['idempotency-key']),
  );

  // Pix keys and transfers
  api.get('/accounts/:id/pix-keys', withId, (c) => pix.listKeys(c, c.req.valid('param').id));
  api.post('/accounts/:id/pix-keys', withId, validate('json', registerPixKeySchema), (c) =>
    pix.registerKey(c, c.req.valid('param').id, c.req.valid('json')),
  );
  api.delete('/pix-keys/:id', withId, (c) => pix.removeKey(c, c.req.valid('param').id));
  api.post('/pix/transfers', withIdempotencyKey, validate('json', pixTransferSchema), (c) =>
    pix.transfer(c, c.req.valid('json'), c.req.valid('header')['idempotency-key']),
  );

  // Transactions (ledger): no PUT/DELETE — corrections are made by reversal.
  api.get('/transactions', validate('query', listTransactionsQuerySchema), (c) =>
    transactions.list(c, c.req.valid('query')),
  );
  api.get('/transactions/:id', withId, (c) => transactions.get(c, c.req.valid('param').id));
  api.post('/transactions/:id/reversal', withId, withIdempotencyKey, (c) =>
    transactions.reverse(c, c.req.valid('param').id, c.req.valid('header')['idempotency-key']),
  );

  // Cards
  api.get('/cards', validate('query', listCardsQuerySchema), (c) => cards.list(c, c.req.valid('query')));
  api.get('/cards/:id', withId, (c) => cards.get(c, c.req.valid('param').id));
  api.post('/cards', validate('json', issueCardSchema), (c) => cards.create(c, c.req.valid('json')));
  api.patch('/cards/:id', withId, validate('json', updateCardSchema), (c) =>
    cards.update(c, c.req.valid('param').id, c.req.valid('json')),
  );
  api.delete('/cards/:id', withId, (c) => cards.delete(c, c.req.valid('param').id));
  api.get('/cards/:id/purchases', withId, (c) => cards.listPurchases(c, c.req.valid('param').id));
  api.post('/cards/:id/purchases', withId, withIdempotencyKey, validate('json', purchaseSchema), (c) =>
    cards.purchase(c, c.req.valid('param').id, c.req.valid('json'), c.req.valid('header')['idempotency-key']),
  );

  // Charges (merchant)
  api.get('/charges', validate('query', listChargesQuerySchema), (c) => charges.list(c, c.req.valid('query')));
  api.get('/charges/:id', withId, (c) => charges.get(c, c.req.valid('param').id));
  api.post('/charges', validate('json', createChargeSchema), (c) => charges.create(c, c.req.valid('json')));
  api.patch('/charges/:id', withId, validate('json', updateChargeSchema), (c) =>
    charges.update(c, c.req.valid('param').id, c.req.valid('json')),
  );
  api.delete('/charges/:id', withId, (c) => charges.delete(c, c.req.valid('param').id));
  api.post('/charges/:id/pay', withId, withIdempotencyKey, (c) =>
    charges.pay(c, c.req.valid('param').id, c.req.valid('header')['idempotency-key']),
  );
  api.post('/charges/:id/refund', withId, withIdempotencyKey, (c) =>
    charges.refund(c, c.req.valid('param').id, c.req.valid('header')['idempotency-key']),
  );

  // Balance summary agent (read-only)
  api.post('/agent/balance-summary', validate('json', balanceSummarySchema), (c) =>
    agent.balanceSummary(c, c.req.valid('json')),
  );
  api.post('/agent/statement-chat', validate('json', statementChatSchema), (c) =>
    agent.statementChat(c, c.req.valid('json')),
  );

  return api;
}
