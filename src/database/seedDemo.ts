/**
 * What it is: the demo data itself (two customers, accounts, Pix keys, cards, a 90-day story and current charges).
 * Why it exists: the same demo data is used by `npm run db:seed` and by per-user workspaces (src/workspaces),
 *   so it lives in one place and no caller has to copy it.
 * Used by: seed.ts (the terminal script) and WorkspaceRegistry (a new workspace starts with this data).
 *
 * How it works:
 *   1. Registrations (customers, accounts, Pix keys, cards) go through the services — same rules as the app.
 *   2. The 90-day story (database/seedHistory.ts) is recorded by LedgerService in chronological order, with past dates.
 *   3. The "current state" (credit purchases, pending/paid charges) is done by the services, dated today.
 * The "random" values come from a fixed-seed generator: running it again produces the same story.
 */
import type { IAnalyticsTracker } from '../analytics/IAnalyticsTracker.ts';
import { createContainer } from '../container.ts';
import { DomainError } from '../domain/errors.ts';
import { Money } from '../domain/value-objects/Money.ts';
import { createDefaultFeeRegistry } from '../services/fees/index.ts';
import { formatBRL } from '../views/format.ts';
import type { DatabaseConnection } from './connection.ts';
import { buildSeedHistory, createRandom, HISTORY_DAYS, monthIndex } from './seedHistory.ts';

const RANDOM_SEED = 20_261_209;
const ENTRIES_PAGE_LIMIT = 10_000;
const MONTH_NAMES = ['M1', 'M2', 'M3'] as const;

/** Numbers for one demo account, shown after the seed runs. */
export interface SeedAccountSummary {
  name: string;
  entries: number;
  balance: string;
  /** "M1 n · M2 n · M3 n", counted from the stored rows. */
  perMonth: string;
}

/** What the demo seed created, ready to print. */
export interface SeedSummary {
  days: number;
  personal: SeedAccountSummary;
  business: SeedAccountSummary;
  pendingDescription: string | null;
  /** Story events skipped because the balance was not enough. */
  skipped: number;
}

/** Options for the demo seed. */
export interface SeedDemoOptions {
  /** Anchors the 90-day story. Tests pass a fixed date. */
  now?: Date;
  /** Analytics for the seed's own service calls. Defaults to the container's (checked and printed, never sent). */
  analytics?: IAnalyticsTracker;
}

/**
 * Fills an empty database with the demo data. Returns null (and writes nothing) when the database already has customers.
 */
export function seedDemoData(db: DatabaseConnection, { now = new Date(), analytics }: SeedDemoOptions = {}): SeedSummary | null {
  const { services } = createContainer({ db, analytics });

  if (services.customers.list({ page: 1, limit: 1 }).total > 0) {
    return null;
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

  // The 90-day story, recorded in chronological order (the balance after each entry depends on the order).
  // Each event is atomic: if there's not enough balance, it is skipped entirely and the seed goes on.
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

  // Current state (today's date), going through the services.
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

  // Summary, counted from the stored rows.
  const summarize = (accountId: string, name: string): SeedAccountSummary => {
    const total = services.transactions.statement(accountId, {}, { page: 1, limit: 1 }).total;
    const counts = [0, 0, 0];
    for (const entry of services.transactions.statement(accountId, {}, { page: 1, limit: ENTRIES_PAGE_LIMIT }).items) {
      const month = monthIndex(now, entry.createdAt);
      counts[month] = (counts[month] ?? 0) + 1;
    }
    return {
      name,
      entries: total,
      balance: formatBRL(services.accounts.getBalance(accountId).balanceCents),
      perMonth: MONTH_NAMES.map((label, index) => `${label} ${counts[index]}`).join(' · '),
    };
  };

  return {
    days: HISTORY_DAYS,
    personal: summarize(marinaAccount.id, marina.name),
    business: summarize(cafeAccount.id, cafe.name),
    pendingDescription: pending1.description,
    skipped,
  };
}
