/**
 * What it is: the `npm run db:seed` script — fills the database with demo data.
 * Why it exists: open the app with a story to tell already:
 *   - Marina Duarte (PF, digital account/Nubank style) opens Café Bom Grão Ltda (PJ, card machine/Stone/InfinitePay style)
 *     in month 1 and moves her life to it: her personal account is busiest in month 1, the café's in month 3.
 *   - The last 90 days, with varied categories (good for the summary agent).
 * Used by: you, from the terminal, right after `npm run db:reset`.
 *
 * How it works:
 *   1. Registrations (customers, accounts, Pix keys, cards) go through the services — same rules as the app.
 *   2. The 90-day story (database/seedHistory.ts) is recorded by LedgerService in chronological order, with past dates.
 *   3. The "current state" (credit purchases, pending/paid charges) is done by the services, dated today.
 * The "random" values come from a fixed-seed generator: running it again produces the same story.
 */
import { loadEnv } from '../config/env.ts';
import { createContainer } from '../container.ts';
import { DomainError } from '../domain/errors.ts';
import { Money } from '../domain/value-objects/Money.ts';
import { createDefaultFeeRegistry } from '../services/fees/index.ts';
import { formatBRL } from '../views/format.ts';
import { openDatabase } from './connection.ts';
import { runMigrations } from './migrate.ts';
import { buildSeedHistory, createRandom, HISTORY_DAYS, monthIndex } from './seedHistory.ts';

const RANDOM_SEED = 20_261_209;
const MONTH_NAMES = ['M1', 'M2', 'M3'] as const;

// ---------------------------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------------------------
const env = loadEnv();
const db = openDatabase(env.DATABASE_PATH);
runMigrations(db);
// Default analytics: events are checked against the tracking plan and printed, never sent.
const { services } = createContainer({ db });

if (services.customers.list({ page: 1, limit: 1 }).total > 0) {
  console.log('The database already has data. Run `npm run db:reset` before the seed.');
  process.exit(0);
}

// Fictional documents, with valid check digits.
const marina = services.customers.create({
  type: 'PF',
  name: 'Marina Duarte',
  document: '529.982.247-25',
  email: 'marina@example.com',
  phone: '11988887777',
});
const cafe = services.customers.create({
  type: 'PJ',
  name: 'Café Bom Grão Ltda',
  document: '11.222.333/0001-81',
  email: 'contato@cafebomgrao.example',
  phone: '1133334444',
});
const marinaAccount = services.accounts.open(marina.id);
const cafeAccount = services.accounts.open(cafe.id);

services.pixKeys.register(marinaAccount.id, { keyType: 'EMAIL', keyValue: 'marina@example.com' });
services.pixKeys.register(marinaAccount.id, { keyType: 'CPF', keyValue: '529.982.247-25' });
services.pixKeys.register(cafeAccount.id, { keyType: 'CNPJ', keyValue: '11.222.333/0001-81' });
services.pixKeys.register(cafeAccount.id, { keyType: 'EMAIL', keyValue: 'contato@cafebomgrao.example' });

const marinaDebitCard = services.cards.issue({
  accountId: marinaAccount.id,
  kind: 'DEBIT',
  isVirtual: true,
  brand: 'MASTERCARD',
});
const marinaCreditCard = services.cards.issue({
  accountId: marinaAccount.id,
  kind: 'CREDIT',
  isVirtual: false,
  brand: 'VISA',
  limitCents: 500_000,
});

// ---------------------------------------------------------------------------------------------
// The 90-day story, recorded in chronological order (the balance after each entry depends on the order).
// Each event is atomic: if there's not enough balance, it is skipped entirely and the seed goes on.
// ---------------------------------------------------------------------------------------------
const now = new Date();
const history = buildSeedHistory({
  now,
  random: createRandom(RANDOM_SEED),
  personal: { accountId: marinaAccount.id, name: marina.name, debitCardLast4: marinaDebitCard.last4 },
  business: { accountId: cafeAccount.id, name: cafe.name },
  fees: createDefaultFeeRegistry(),
  record: (entry) => services.ledger.record(entry),
});

let skipped = 0;
for (const event of history) {
  try {
    db.transaction(() => event.record(event.when.toISOString()))();
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    skipped += 1;
  }
}

// ---------------------------------------------------------------------------------------------
// Current state (today's date), going through the services
// ---------------------------------------------------------------------------------------------
services.cards.purchase(
  marinaCreditCard.id,
  { amount: Money.fromCents(359_700), merchantName: 'Loja Fone & Cia', category: 'SHOPPING', installments: 3 },
  'seed-credit-purchase-1',
);
services.cards.purchase(
  marinaCreditCard.id,
  { amount: Money.fromCents(18_900), merchantName: 'Restaurante Varanda', category: 'FOOD', installments: 1 },
  'seed-credit-purchase-2',
);

const pending1 = services.charges.create(cafeAccount.id, { amountCents: 45_000, method: 'CREDIT', installments: 3, description: 'Mesa para evento corporativo' });
services.charges.create(cafeAccount.id, { amountCents: 12_990, method: 'PAYMENT_LINK', installments: 2, description: 'Kit cafés especiais' });
const paidPix = services.charges.create(cafeAccount.id, { amountCents: 8_990, method: 'PIX', installments: 1, description: 'Café especial 1kg' });
const paidDebit = services.charges.create(cafeAccount.id, { amountCents: 21_000, method: 'DEBIT', installments: 1, description: 'Cafeteira italiana' });
const refunded = services.charges.create(cafeAccount.id, { amountCents: 5_000, method: 'DEBIT', installments: 1, description: 'Bolo de cenoura' });
const canceled = services.charges.create(cafeAccount.id, { amountCents: 3_500, method: 'PIX', installments: 1, description: 'Pedido duplicado' });
services.charges.pay(paidPix.id, 'seed-pay-0001');
services.charges.pay(paidDebit.id, 'seed-pay-0002');
services.charges.pay(refunded.id, 'seed-pay-0003');
services.charges.refund(refunded.id, 'seed-refund-0001');
services.charges.cancel(canceled.id);

// ---------------------------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------------------------
const ENTRIES_PAGE_LIMIT = 10_000;
const countFor = (accountId: string) => services.transactions.statement(accountId, {}, { page: 1, limit: 1 }).total;
const balanceOf = (accountId: string) => formatBRL(services.accounts.getBalance(accountId).balanceCents);

/** Entries per story month (M1 to M3) for one account, counted from the stored rows. */
function countsPerMonth(accountId: string): string {
  const counts = [0, 0, 0];
  for (const entry of services.transactions.statement(accountId, {}, { page: 1, limit: ENTRIES_PAGE_LIMIT }).items) {
    const month = monthIndex(now, entry.createdAt);
    counts[month] = (counts[month] ?? 0) + 1;
  }
  return MONTH_NAMES.map((name, index) => `${name} ${counts[index]}`).join(' · ');
}

console.log(`
Seed done (last ${HISTORY_DAYS} days).
  ${marina.name} (PF): ${countFor(marinaAccount.id)} entries · balance ${balanceOf(marinaAccount.id)}
    per month: ${countsPerMonth(marinaAccount.id)}
  ${cafe.name} (PJ): ${countFor(cafeAccount.id)} entries · balance ${balanceOf(cafeAccount.id)} · highlighted pending charge: ${pending1.description}
    per month: ${countsPerMonth(cafeAccount.id)}
  Events skipped for lack of balance: ${skipped}
`);
db.close();
