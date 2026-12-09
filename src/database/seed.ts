/**
 * What it is: the `npm run db:seed` script — fills the database with demo data.
 * Why it exists: open the app with a story to tell already:
 *   - Marina Duarte (PF, digital account/Nubank style): salary, rent, groceries, transport, cards...
 *   - Café Bom Grão (PJ, card machine/Stone/InfinitePay style): sales with fees, suppliers, charges.
 *   ~60 entries over 60 days for each, with varied categories (good for the summary agent).
 * Used by: you, from the terminal, right after `npm run db:reset`.
 *
 * How it works:
 *   1. Registrations (customers, accounts, Pix keys, cards) go through the services — same rules as the app.
 *   2. The history of the last 60 days is recorded by LedgerService in chronological order, with past dates.
 *   3. The "current state" (credit purchases, pending/paid charges) is done by the services, dated today.
 * The "random" values come from a fixed-seed generator: running it again produces the same story.
 */
import { ConsoleTracker } from '../analytics/ConsoleTracker.ts';
import { loadEnv } from '../config/env.ts';
import { createContainer } from '../container.ts';
import type { TransactionCategory, TransactionKind } from '../domain/enums.ts';
import { DomainError } from '../domain/errors.ts';
import { Money } from '../domain/value-objects/Money.ts';
import { createDefaultFeeRegistry } from '../services/fees/index.ts';
import type { LedgerEntry } from '../services/LedgerService.ts';
import { formatBRL } from '../views/format.ts';
import { openDatabase } from './connection.ts';
import { runMigrations } from './migrate.ts';

const HISTORY_DAYS = 60;
const RANDOM_SEED = 20_261_209;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_HOUR = 8;
const LAST_HOUR = 21;
const MINUTES_PER_HOUR = 60;

// ---------------------------------------------------------------------------------------------
// Seeded pseudo-random generator (mulberry32): same result on every run.
// ---------------------------------------------------------------------------------------------
function createRandom(seed: number) {
  let state = seed;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    /** Integer between min and max (inclusive). */
    between: (min: number, max: number) => Math.floor(next() * (max - min + 1)) + min,
    /** Any item from the list. */
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T,
    /** True with the given probability (0 to 1). */
    chance: (probability: number) => next() < probability,
  };
}

const random = createRandom(RANDOM_SEED);
const now = new Date();

/** An instant `daysAgo` days ago, at a "random" business hour. */
function daysAgo(days: number): Date {
  const date = new Date(now.getTime() - days * ONE_DAY_MS);
  date.setHours(random.between(FIRST_HOUR, LAST_HOUR), random.between(0, MINUTES_PER_HOUR - 1), 0, 0);
  return date;
}

/** A history event: when, and which entries it generates (can be more than one, linked). */
interface HistoryEvent {
  when: Date;
  record: (occurredAt: string) => void;
}

// ---------------------------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------------------------
const env = loadEnv();
const db = openDatabase(env.DATABASE_PATH);
runMigrations(db);
const { services } = createContainer({ db, analytics: new ConsoleTracker() });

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
// Shortcuts to build entries
// ---------------------------------------------------------------------------------------------
const record = (entry: LedgerEntry) => services.ledger.record(entry);

function cardPurchase(days: number, merchant: string, category: TransactionCategory, min: number, max: number): HistoryEvent {
  return {
    when: daysAgo(days),
    record: (occurredAt) =>
      record({
        accountId: marinaAccount.id,
        type: 'CARD_PURCHASE',
        direction: 'DEBIT',
        amount: Money.fromCents(random.between(min, max)),
        category,
        kind: 'CARD_PURCHASE',
        description: `•••• ${marinaDebitCard.last4}`,
        counterpartyName: merchant,
        occurredAt,
      }),
  };
}

/** Pix sent. `kind` says what it was (rent, electricity bill...); `description` is the free-text detail (can be empty). */
function pixOut(accountId: string, days: number, to: string, kind: TransactionKind, description: string, category: TransactionCategory, cents: number): HistoryEvent {
  return {
    when: daysAgo(days),
    record: (occurredAt) =>
      record({
        accountId,
        type: 'PIX_OUT',
        kind,
        direction: 'DEBIT',
        amount: Money.fromCents(cents),
        category,
        description,
        counterpartyName: to,
        occurredAt,
      }),
  };
}

/** Pix received, with the income kind (salary, bill split...). */
function pixIn(accountId: string, days: number, from: string, kind: TransactionKind, description: string, category: TransactionCategory, cents: number): HistoryEvent {
  return {
    when: daysAgo(days),
    record: (occurredAt) =>
      record({
        accountId,
        type: 'PIX_IN',
        kind,
        direction: 'CREDIT',
        amount: Money.fromCents(cents),
        category,
        description,
        counterpartyName: from,
        occurredAt,
      }),
  };
}

/** Marina pays for coffee by Pix: money out of her account and into the merchant's, linked. */
function coffeeByPix(days: number): HistoryEvent {
  return {
    when: daysAgo(days),
    record: (occurredAt) => {
      const amount = Money.fromCents(random.between(1_200, 2_800));
      const sent = record({
        accountId: marinaAccount.id,
        type: 'PIX_OUT',
        direction: 'DEBIT',
        amount,
        category: 'FOOD',
        description: 'Café e pão de queijo',
        counterpartyName: cafe.name,
        occurredAt,
      });
      record({
        accountId: cafeAccount.id,
        type: 'PIX_IN',
        direction: 'CREDIT',
        amount,
        category: 'SALES',
        description: 'Café e pão de queijo',
        counterpartyName: marina.name,
        relatedTransactionId: sent.id,
        occurredAt,
      });
    },
  };
}

const feeRegistry = createDefaultFeeRegistry();
const SALE_ITEMS = ['Café especial 250g', 'Combo café da manhã', 'Bolo de fubá', 'Kit presente', 'Cafeteira italiana', 'Encomenda para evento'];
const SALE_METHODS = ['PIX', 'DEBIT', 'CREDIT', 'CREDIT', 'PAYMENT_LINK'] as const;

/** Card-machine sale: the gross amount comes in and the fee goes out (calculated with the app's own table). */
function sale(days: number): HistoryEvent {
  return {
    when: daysAgo(days),
    record: (occurredAt) => {
      const method = random.pick(SALE_METHODS);
      const installments = method === 'CREDIT' || method === 'PAYMENT_LINK' ? random.pick([1, 1, 2, 3, 6]) : 1;
      const amount = Money.fromCents(random.between(2_500, 48_000));
      const fee = feeRegistry.feeFor(method, amount, installments);
      const item = random.pick(SALE_ITEMS);
      const settlement = record({
        accountId: cafeAccount.id,
        type: 'CHARGE_SETTLEMENT',
        direction: 'CREDIT',
        amount,
        category: 'SALES',
        kind: 'SALE',
        description: item,
        occurredAt,
      });
      if (fee.isZero()) return;
      record({
        accountId: cafeAccount.id,
        type: 'FEE',
        direction: 'DEBIT',
        amount: fee,
        category: 'FEES',
        kind: 'SALE_FEE',
        description: item,
        relatedTransactionId: settlement.id,
        occurredAt,
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 60-day history
// ---------------------------------------------------------------------------------------------
const history: HistoryEvent[] = [];
// Two "months" of recurring entries. The second starts 29 days ago so the salary falls inside the 30-day window.
const MONTH_DAYS = [HISTORY_DAYS, HISTORY_DAYS - 31];

// Marina: income and fixed bills
for (const start of MONTH_DAYS) {
  history.push(pixIn(marinaAccount.id, start, 'Nuvem Tecnologia Ltda', 'SALARY', '', 'INCOME', 650_000));
  history.push(pixOut(marinaAccount.id, start - 5, 'Imobiliária Lar Doce', 'RENT', '', 'HOUSING', 180_000));
  history.push(pixOut(marinaAccount.id, start - 8, 'Energia Paulista', 'ELECTRICITY_BILL', '', 'SERVICES', random.between(14_000, 19_000)));
  history.push(pixOut(marinaAccount.id, start - 9, 'Fibra Já Internet', 'INTERNET_BILL', '', 'SERVICES', 11_990));
  history.push(cardPurchase(start - 10, 'Streaming Play', 'LEISURE', 5_590, 5_590));
  history.push(cardPurchase(start - 12, 'Escola de Dados Online', 'EDUCATION', 29_900, 29_900));
}
// Marina: day to day
for (let day = HISTORY_DAYS - 1; day >= 1; day -= 7) {
  history.push(cardPurchase(day, random.pick(['Mercado Central', 'Hortifruti da Vila', 'Supermercado Bom Preço']), 'FOOD', 8_000, 34_000));
  history.push(cardPurchase(day - 2, random.pick(['Uber', '99']), 'TRANSPORT', 1_500, 4_500));
  if (random.chance(0.7)) history.push(cardPurchase(day - 4, random.pick(['Uber', '99', 'Metrô SP']), 'TRANSPORT', 440, 3_800));
  if (random.chance(0.6)) history.push(cardPurchase(day - 3, random.pick(['Restaurante Sabor Caseiro', 'Pizzaria Napoli', 'Sushi Bar Kyoto']), 'FOOD', 3_500, 12_000));
  history.push(coffeeByPix(day - 1));
}
history.push(cardPurchase(41, 'Drogaria Saúde', 'HEALTH', 2_500, 9_000));
history.push(cardPurchase(16, 'Drogaria Saúde', 'HEALTH', 2_500, 12_000));
history.push(cardPurchase(33, 'Cine Arte', 'LEISURE', 4_400, 8_800));
history.push(cardPurchase(12, 'Livraria Página', 'SHOPPING', 6_000, 15_000));
history.push(pixIn(marinaAccount.id, 20, 'Lucas Prado', 'BILL_SPLIT', 'Jantar', 'TRANSFERS', 8_750));
// An unusual expense in the last week: good for the agent to point out "what deserves attention".
history.push(cardPurchase(3, 'Eletro Center', 'SHOPPING', 89_900, 89_900));

// Café Bom Grão: initial capital, sales and expenses
history.push({
  when: daysAgo(HISTORY_DAYS),
  record: (occurredAt) =>
    record({
      accountId: cafeAccount.id,
      type: 'DEPOSIT',
      kind: 'CAPITAL_CONTRIBUTION',
      direction: 'CREDIT',
      amount: Money.fromCents(500_000),
      category: 'INCOME',
      description: '',
      occurredAt,
    }),
});
for (let day = HISTORY_DAYS - 1; day >= 1; day -= 3) history.push(sale(day));
for (const start of MONTH_DAYS) {
  history.push(pixOut(cafeAccount.id, start - 4, 'Shopping Vila Nova', 'RENT', 'Ponto comercial', 'HOUSING', 150_000));
  history.push(pixOut(cafeAccount.id, start - 6, 'Distribuidora Grão Fino', 'SUPPLIER_PAYMENT', 'Café em grãos', 'SHOPPING', random.between(45_000, 70_000)));
  history.push(pixOut(cafeAccount.id, start - 20, 'Laticínios Serra', 'SUPPLIER_PAYMENT', 'Leite e derivados', 'SHOPPING', random.between(18_000, 26_000)));
  history.push(pixOut(cafeAccount.id, start - 15, 'Energia Paulista', 'ELECTRICITY_BILL', '', 'SERVICES', random.between(30_000, 42_000)));
}

// Record in chronological order (the balance after each entry depends on the order).
// Each event is atomic: if there's not enough balance, it is skipped entirely and the seed goes on.
let skipped = 0;
for (const event of history.sort((a, b) => a.when.getTime() - b.when.getTime())) {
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
const countFor = (accountId: string) => services.transactions.statement(accountId, {}, { page: 1, limit: 1 }).total;
const balanceOf = (accountId: string) => formatBRL(services.accounts.getBalance(accountId).balanceCents);

console.log(`
Seed done.
  ${marina.name} (PF): ${countFor(marinaAccount.id)} entries · balance ${balanceOf(marinaAccount.id)}
  ${cafe.name} (PJ): ${countFor(cafeAccount.id)} entries · balance ${balanceOf(cafeAccount.id)} · highlighted pending charge: ${pending1.description}
  Events skipped for lack of balance: ${skipped}
`);
db.close();
