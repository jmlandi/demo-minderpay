/**
 * What it is: the 90-day history of the demo seed, as one story (no database access).
 * Why it exists: Marina Duarte (CPF) opens Café Bom Grão Ltda (CNPJ) in month 1 and moves her life to it.
 *   Her personal account is busiest in month 1; the business account is busiest in month 3.
 *   Months: M1 = 90 to 61 days ago, M2 = 60 to 31, M3 = 30 to 1.
 * Used by: database/seed.ts (runs the events in order), tests/unit/database/seedHistory.test.ts.
 */
import type { TransactionCategory, TransactionKind } from '../domain/enums.ts';
import { Money } from '../domain/value-objects/Money.ts';
import type { FeeCalculatorRegistry } from '../services/fees/FeeCalculatorRegistry.ts';
import type { LedgerEntry } from '../services/LedgerService.ts';

/** How many days back the story reaches (M1 to M3, 30 days each). */
export const HISTORY_DAYS = 90;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_HOUR = 8;
const LAST_HOUR = 21;
const MINUTES_PER_HOUR = 60;
/** Days ago on which each month starts (salary and fixed bills repeat on these days). */
const MONTH_STARTS = [89, 59, 29] as const;
/** Her savings, withdrawn on day 90: they fund the capital she puts into the café. */
const SAVINGS_CENTS = 1_200_000;

/** Seeded pseudo-random generator (mulberry32): the same seed gives the same story. */
export function createRandom(seed: number) {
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

/** A history event: when it happened, and the ledger entries it records (one or more, linked). */
export interface HistoryEvent {
  when: Date;
  record: (occurredAt: string) => void;
}

/** Everything the story needs: the accounts, the random source, the fee table and where entries go. */
export interface SeedHistoryContext {
  now: Date;
  random: ReturnType<typeof createRandom>;
  personal: { accountId: string; name: string; debitCardLast4: string };
  business: { accountId: string; name: string };
  fees: FeeCalculatorRegistry;
  record: (entry: LedgerEntry) => { id: string };
}

/** Counterparty and kind of a Pix or bill payment. */
interface PixDetails {
  counterparty: string;
  kind: TransactionKind;
  description: string;
  category: TransactionCategory;
  cents: number;
}

/** One side of a linked Pix: the account, what it was, and who was on the other side. */
interface TransferLeg {
  accountId: string;
  kind: TransactionKind;
  description: string;
  category: TransactionCategory;
  counterpartyName: string;
}

const GROCERIES = ['Mercado Central', 'Hortifruti da Vila', 'Supermercado Bom Preço'];
const RESTAURANTS = ['Restaurante Sabor Caseiro', 'Pizzaria Napoli', 'Sushi Bar Kyoto'];
const SALE_ITEMS = ['Café especial 250g', 'Combo café da manhã', 'Bolo de fubá', 'Kit presente', 'Cafeteira italiana', 'Encomenda para evento'];
const SALE_METHODS = ['PIX', 'DEBIT', 'CREDIT', 'CREDIT', 'PAYMENT_LINK'] as const;

/**
 * Which story month (0 = M1, 1 = M2, 2 = M3) an occurrence falls in, counted in whole calendar days from `now`.
 * Calendar days, not hours: an event's hour can be later or earlier than "now" on its own day.
 */
export function monthIndex(now: Date, occurredAt: string): number {
  const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const daysAgo = Math.round((startOfDay(now) - startOfDay(new Date(occurredAt))) / ONE_DAY_MS);
  if (daysAgo > 60) return 0;
  return daysAgo > 30 ? 1 : 2;
}

/** Builds the whole story, sorted by time. Each event is recorded on its own by the caller. */
export function buildSeedHistory(ctx: SeedHistoryContext): HistoryEvent[] {
  const events = [...personalEvents(ctx), ...businessEvents(ctx), ...linkedTransfers(ctx)];
  return events.sort((a, b) => a.when.getTime() - b.when.getTime());
}

/** Days from `from` down to `to` (both inclusive), every `step` days. */
function daysEvery(from: number, to: number, step: number): number[] {
  const days: number[] = [];
  for (let day = from; day >= to; day -= step) days.push(day);
  return days;
}

/** An instant `days` ago, at a "random" business hour. */
function daysAgo(ctx: SeedHistoryContext, days: number): Date {
  const date = new Date(ctx.now.getTime() - days * ONE_DAY_MS);
  date.setHours(ctx.random.between(FIRST_HOUR, LAST_HOUR), ctx.random.between(0, MINUTES_PER_HOUR - 1), 0, 0);
  return date;
}

function personalEvents(ctx: SeedHistoryContext): HistoryEvent[] {
  const { accountId } = ctx.personal;
  const events: HistoryEvent[] = [];
  events.push(savingsWithdrawal(ctx));
  for (const start of MONTH_STARTS) events.push(...monthlyBills(ctx, start));
  for (const day of [89, 59]) events.push(pixIn(ctx, accountId, day, salary()));
  events.push(cardPurchase(ctx, 77, 'Escola de Dados Online', 'EDUCATION', 29_900, 29_900));
  events.push(...daysEvery(88, 61, 3).flatMap((day) => dayToDay(ctx, day)));
  events.push(...daysEvery(58, 31, 6).flatMap((day) => dayToDay(ctx, day)));
  events.push(...daysEvery(28, 1, 10).flatMap((day) => dayToDay(ctx, day)));
  events.push(...m1Extras(ctx), ...m2Extras(ctx));
  // An unusual expense in the last week: good for the agent to point out "what deserves attention".
  events.push(cardPurchase(ctx, 3, 'Eletro Center', 'SHOPPING', 89_900, 89_900));
  // Her Café purchases before she owns it: supplier bills paid from her own account in month 1.
  for (const day of [70, 65]) {
    events.push(supplierPayment(ctx, ctx.personal.accountId, day, 'Distribuidora Grão Fino', 'Café em grãos', 45_000, 70_000));
  }
  return events;
}

/** Savings credited to her account on day 90, before any other entry, so she never starts from zero. */
function savingsWithdrawal(ctx: SeedHistoryContext): HistoryEvent {
  return {
    when: daysAgo(ctx, HISTORY_DAYS),
    record: (occurredAt) =>
      ctx.record({
        accountId: ctx.personal.accountId,
        type: 'DEPOSIT',
        kind: 'DEPOSIT',
        direction: 'CREDIT',
        amount: Money.fromCents(SAVINGS_CENTS),
        category: 'INCOME',
        description: 'Resgate da poupança',
        occurredAt,
      }),
  };
}

function salary(): PixDetails {
  return { counterparty: 'Nuvem Tecnologia Ltda', kind: 'SALARY', description: '', category: 'INCOME', cents: 650_000 };
}

/** Rent, electricity, internet and streaming: the same payees each month, on the month's start day. */
function monthlyBills(ctx: SeedHistoryContext, start: number): HistoryEvent[] {
  const { accountId } = ctx.personal;
  return [
    pixOut(ctx, accountId, start - 5, { counterparty: 'Imobiliária Lar Doce', kind: 'RENT', description: '', category: 'HOUSING', cents: 180_000 }),
    pixOut(ctx, accountId, start - 8, { counterparty: 'Energia Paulista', kind: 'ELECTRICITY_BILL', description: '', category: 'SERVICES', cents: ctx.random.between(14_000, 19_000) }),
    pixOut(ctx, accountId, start - 9, { counterparty: 'Fibra Já Internet', kind: 'INTERNET_BILL', description: '', category: 'SERVICES', cents: 11_990 }),
    cardPurchase(ctx, start - 10, 'Streaming Play', 'LEISURE', 5_590, 5_590),
  ];
}

/** One day-to-day round: groceries, rides and sometimes a restaurant. */
function dayToDay(ctx: SeedHistoryContext, day: number): HistoryEvent[] {
  const events = [
    cardPurchase(ctx, day, ctx.random.pick(GROCERIES), 'FOOD', 8_000, 34_000),
    cardPurchase(ctx, day - 2, ctx.random.pick(['Uber', '99']), 'TRANSPORT', 1_500, 4_500),
  ];
  if (ctx.random.chance(0.7)) events.push(cardPurchase(ctx, day - 4, ctx.random.pick(['Uber', '99', 'Metrô SP']), 'TRANSPORT', 440, 3_800));
  if (ctx.random.chance(0.6)) events.push(cardPurchase(ctx, day - 3, ctx.random.pick(RESTAURANTS), 'FOOD', 3_500, 12_000));
  return events;
}

function m1Extras(ctx: SeedHistoryContext): HistoryEvent[] {
  return [
    cardPurchase(ctx, 80, 'Drogaria Saúde', 'HEALTH', 2_500, 9_000),
    cardPurchase(ctx, 72, 'Cine Arte', 'LEISURE', 4_400, 8_800),
    cardPurchase(ctx, 66, 'Livraria Página', 'SHOPPING', 6_000, 15_000),
    pixIn(ctx, ctx.personal.accountId, 78, { counterparty: 'Lucas Prado', kind: 'BILL_SPLIT', description: 'Jantar', category: 'TRANSFERS', cents: 8_750 }),
  ];
}

function m2Extras(ctx: SeedHistoryContext): HistoryEvent[] {
  return [cardPurchase(ctx, 45, 'Drogaria Saúde', 'HEALTH', 2_500, 12_000)];
}

/** Café Bom Grão: rent, electricity and supplier bills on the days the story sets, plus the sales. */
function businessEvents(ctx: SeedHistoryContext): HistoryEvent[] {
  const { accountId } = ctx.business;
  const events: HistoryEvent[] = [
    ...daysEvery(74, 61, 5),
    ...daysEvery(60, 31, 3),
    ...daysEvery(30, 1, 1),
  ].map((day) => sale(ctx, day));
  for (const day of [55, 25]) {
    events.push(pixOut(ctx, accountId, day, { counterparty: 'Shopping Vila Nova', kind: 'RENT', description: 'Ponto comercial', category: 'HOUSING', cents: 150_000 }));
  }
  for (const day of [50, 20]) {
    events.push(pixOut(ctx, accountId, day, { counterparty: 'Energia Paulista', kind: 'ELECTRICITY_BILL', description: '', category: 'SERVICES', cents: ctx.random.between(30_000, 42_000) }));
  }
  for (const day of [53, 23, 10]) events.push(supplierPayment(ctx, accountId, day, 'Distribuidora Grão Fino', 'Café em grãos', 45_000, 70_000));
  for (const day of [40, 20, 6]) events.push(supplierPayment(ctx, accountId, day, 'Laticínios Serra', 'Leite e derivados', 18_000, 26_000));
  return events;
}

/** The capital Marina puts into the café (day 75) and the owner's draw back to her (day 25), each a linked Pix. */
function linkedTransfers(ctx: SeedHistoryContext): HistoryEvent[] {
  const personal = ctx.personal;
  const business = ctx.business;
  return [
    linkedPix(ctx, 75, 500_000,
      { accountId: personal.accountId, kind: 'PIX_SENT', description: 'Aporte inicial', category: 'TRANSFERS', counterpartyName: business.name },
      { accountId: business.accountId, kind: 'CAPITAL_CONTRIBUTION', description: '', category: 'INCOME', counterpartyName: personal.name }),
    linkedPix(ctx, 25, 400_000,
      { accountId: business.accountId, kind: 'PIX_SENT', description: 'Pró-labore', category: 'TRANSFERS', counterpartyName: personal.name },
      { accountId: personal.accountId, kind: 'PIX_RECEIVED', description: 'Pró-labore', category: 'INCOME', counterpartyName: business.name }),
  ];
}

function cardPurchase(ctx: SeedHistoryContext, days: number, merchant: string, category: TransactionCategory, min: number, max: number): HistoryEvent {
  return {
    when: daysAgo(ctx, days),
    record: (occurredAt) =>
      ctx.record({
        accountId: ctx.personal.accountId,
        type: 'CARD_PURCHASE',
        direction: 'DEBIT',
        amount: Money.fromCents(ctx.random.between(min, max)),
        category,
        kind: 'CARD_PURCHASE',
        description: `•••• ${ctx.personal.debitCardLast4}`,
        counterpartyName: merchant,
        occurredAt,
      }),
  };
}

/** Pix sent, with the kind (rent, electricity bill...) and the free-text detail (can be empty). */
function pixOut(ctx: SeedHistoryContext, accountId: string, days: number, details: PixDetails): HistoryEvent {
  return {
    when: daysAgo(ctx, days),
    record: (occurredAt) =>
      ctx.record({
        accountId,
        type: 'PIX_OUT',
        kind: details.kind,
        direction: 'DEBIT',
        amount: Money.fromCents(details.cents),
        category: details.category,
        description: details.description,
        counterpartyName: details.counterparty,
        occurredAt,
      }),
  };
}

/** Pix received, with the income kind (salary, bill split...). */
function pixIn(ctx: SeedHistoryContext, accountId: string, days: number, details: PixDetails): HistoryEvent {
  return {
    when: daysAgo(ctx, days),
    record: (occurredAt) =>
      ctx.record({
        accountId,
        type: 'PIX_IN',
        kind: details.kind,
        direction: 'CREDIT',
        amount: Money.fromCents(details.cents),
        category: details.category,
        description: details.description,
        counterpartyName: details.counterparty,
        occurredAt,
      }),
  };
}

/** A supplier bill paid by Pix, with a random amount in the given range. */
function supplierPayment(ctx: SeedHistoryContext, accountId: string, days: number, supplier: string, description: string, min: number, max: number): HistoryEvent {
  return pixOut(ctx, accountId, days, { counterparty: supplier, kind: 'SUPPLIER_PAYMENT', description, category: 'SHOPPING', cents: ctx.random.between(min, max) });
}

/** A Pix from one account to another: the sent entry, then the received one linked to it. */
function linkedPix(ctx: SeedHistoryContext, days: number, cents: number, sender: TransferLeg, receiver: TransferLeg): HistoryEvent {
  return {
    when: daysAgo(ctx, days),
    record: (occurredAt) => {
      const sent = ctx.record({
        accountId: sender.accountId,
        type: 'PIX_OUT',
        kind: sender.kind,
        direction: 'DEBIT',
        amount: Money.fromCents(cents),
        category: sender.category,
        description: sender.description,
        counterpartyName: sender.counterpartyName,
        occurredAt,
      });
      ctx.record({
        accountId: receiver.accountId,
        type: 'PIX_IN',
        kind: receiver.kind,
        direction: 'CREDIT',
        amount: Money.fromCents(cents),
        category: receiver.category,
        description: receiver.description,
        counterpartyName: receiver.counterpartyName,
        relatedTransactionId: sent.id,
        occurredAt,
      });
    },
  };
}

/** Card-machine sale: the gross amount comes in and the fee goes out (calculated with the app's own table). */
function sale(ctx: SeedHistoryContext, days: number): HistoryEvent {
  return {
    when: daysAgo(ctx, days),
    record: (occurredAt) => {
      const method = ctx.random.pick(SALE_METHODS);
      const installments = method === 'CREDIT' || method === 'PAYMENT_LINK' ? ctx.random.pick([1, 1, 2, 3, 6]) : 1;
      const amount = Money.fromCents(ctx.random.between(2_500, 48_000));
      const fee = ctx.fees.feeFor(method, amount, installments);
      const item = ctx.random.pick(SALE_ITEMS);
      const settlement = ctx.record({
        accountId: ctx.business.accountId,
        type: 'CHARGE_SETTLEMENT',
        direction: 'CREDIT',
        amount,
        category: 'SALES',
        kind: 'SALE',
        description: item,
        occurredAt,
      });
      if (fee.isZero()) return;
      ctx.record({
        accountId: ctx.business.accountId,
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
