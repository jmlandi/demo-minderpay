/**
 * What it is: the tracking plan. Every product event the app may send, its properties, and which providers get it.
 * Why it exists: one file to review when governing analytics. The TypeScript types, the runtime check, the routing
 *   to each provider and docs/TRACKING_PLAN.md all come from here.
 *
 *   Rules: names are snake_case `object_action`. Properties are ids, amounts and closed lists only, never personal
 *   data (CPF, email, name, phone) or free text. A property that is not listed here makes the event be dropped.
 * Used by: IAnalyticsTracker (types), GovernedTracker (check and routing), views (click ids), renderTrackingPlan.
 */
import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  CARD_KINDS,
  CARD_STATUSES,
  CHARGE_METHODS,
  CUSTOMER_TYPES,
  PIX_KEY_TYPES,
  TRANSACTION_CATEGORIES,
} from '../domain/enums.ts';
import { LOCALES } from '../i18n/locales.ts';

/** Groups of events. Providers subscribe to groups, not to single events. */
export const EVENT_CATEGORIES = ['screen', 'interaction', 'account', 'transfer', 'transaction', 'card', 'agent'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

/** Groups that describe something the customer actually did with the account (no screens or clicks). */
const BUSINESS_CATEGORIES: readonly EventCategory[] = ['account', 'transfer', 'transaction', 'card', 'agent'];

/**
 * Which groups each provider receives. To change what a provider gets, edit its line.
 * To add a provider, add a line here and pass its tracker to GovernedTracker in analyticsWiring.ts.
 */
export const DESTINATION_ROUTES = {
  amplitude: EVENT_CATEGORIES,
  braze: BUSINESS_CATEGORIES,
  airbridge: BUSINESS_CATEGORIES,
} satisfies Record<string, readonly EventCategory[]>;
export type DestinationName = keyof typeof DESTINATION_ROUTES;

/** Screens that report page views. The name is sent instead of the URL, which can carry a Pix key (an email). */
export const SCREENS = [
  'sign_in',
  'welcome',
  'home',
  'statement',
  'statement_chat',
  'summary',
  'pix_key',
  'pix_amount',
  'pix_confirm',
  'pix_receipt',
  'pix_keys',
  'charges',
  'cards',
  'error',
] as const;
export type Screen = (typeof SCREENS)[number];

/** Every button and link that reports a click. A screen marks one with `data-track="<id>"`. */
export const CLICK_IDS = [
  'nav_home',
  'nav_statement',
  'nav_pix',
  'nav_charges',
  'nav_cards',
  'header_home',
  'header_language',
  'header_sign_out',
  'sign_in_customer',
  'home_balance_toggle',
  'shortcut_pix',
  'shortcut_charges',
  'shortcut_cards',
  'home_full_statement',
  'home_agent_cta',
  'statement_tab_list',
  'statement_tab_chat',
  'statement_filter_all',
  'statement_filter_in',
  'statement_filter_out',
  'statement_load_more',
  'chat_suggestion',
  'chat_ask',
  'chat_new_conversation',
  'summary_back',
  'summary_period',
  'summary_ask',
  'summary_see_charges',
  'pix_tab_send',
  'pix_tab_keys',
  'pix_continue',
  'pix_demo_recipient',
  'pix_review',
  'pix_change_key',
  'pix_confirm',
  'pix_change_amount',
  'pix_back_home',
  'pix_key_create',
  'pix_key_edit',
  'pix_key_save',
  'pix_key_delete',
  'charge_calculate',
  'charge_create',
  'charge_pay',
  'charge_cancel',
  'charge_refund',
  'card_request',
  'card_block',
  'card_unblock',
  'error_back_home',
] as const;
export type ClickId = (typeof CLICK_IDS)[number];

// Building blocks. Every id is a UUID from `randomUUID()`, so an 11-digit CPF or a phone number cannot pass as one.
const id = z.uuid();
const cents = z.number().int().nonnegative();
const count = z.number().int().positive();
const screen = z.enum(SCREENS);
const locale = z.enum(LOCALES);
const answerSource = z.enum(['llm', 'mock']);

/** Shorthand for one plan entry. `strictObject` rejects any property that is not listed. */
function define<Shape extends z.ZodRawShape>(category: EventCategory, description: string, shape: Shape) {
  return { category, description, properties: z.strictObject(shape) };
}

const charge = {
  accountId: id,
  chargeId: id,
  method: z.enum(CHARGE_METHODS),
  installments: count,
  amountCents: cents,
};

/** The events. */
export const TRACKING_PLAN = {
  page_viewed: define('screen', 'A screen was shown', { screen, locale, accountId: id.optional() }),
  element_clicked: define('interaction', 'A tracked button or link was clicked', {
    elementId: z.enum(CLICK_IDS),
    screen,
    accountId: id.optional(),
  }),

  signed_in: define('account', 'A customer signed in', { accountId: id }),
  signed_out: define('account', 'A customer signed out', { accountId: id }),
  language_changed: define('account', 'The screen language was switched', { locale, accountId: id.optional() }),
  account_created: define('account', 'An account was opened', { accountId: id, customerType: z.enum(CUSTOMER_TYPES) }),
  account_status_changed: define('account', 'An account was blocked, unblocked or closed', {
    accountId: id,
    status: z.enum(ACCOUNT_STATUSES),
  }),

  pix_sent: define('transfer', 'A Pix transfer left the account', {
    accountId: id,
    transactionId: id,
    amountCents: cents,
    isInternal: z.boolean(),
  }),
  pix_received: define('transfer', 'A Pix transfer arrived from another account in this bank', {
    accountId: id,
    amountCents: cents,
  }),
  pix_failed: define('transfer', 'A Pix transfer was refused', {
    accountId: id,
    amountCents: cents,
    /** Error code such as INSUFFICIENT_FUNDS, never the message. */
    reason: z.string().regex(/^[A-Z0-9_]{1,64}$/),
  }),
  pix_key_created: define('transfer', 'A Pix key was registered', { accountId: id, keyType: z.enum(PIX_KEY_TYPES) }),
  pix_key_deleted: define('transfer', 'A Pix key was removed', { accountId: id, keyType: z.enum(PIX_KEY_TYPES) }),

  deposit_made: define('transaction', 'Money was deposited', { accountId: id, transactionId: id, amountCents: cents }),
  transaction_reversed: define('transaction', 'A transaction was reversed', {
    accountId: id,
    transactionId: id,
    amountCents: cents,
  }),
  charge_created: define('transaction', 'A merchant created a charge', charge),
  charge_paid: define('transaction', 'A charge was paid', { ...charge, feeCents: cents }),
  charge_canceled: define('transaction', 'A pending charge was canceled', charge),
  charge_refunded: define('transaction', 'A paid charge was refunded', charge),
  card_purchase_made: define('transaction', 'A purchase was made with a card', {
    accountId: id,
    cardId: id,
    cardKind: z.enum(CARD_KINDS),
    amountCents: cents,
    installments: count,
    category: z.enum(TRANSACTION_CATEGORIES),
  }),

  card_issued: define('card', 'A card was issued', {
    accountId: id,
    cardId: id,
    cardKind: z.enum(CARD_KINDS),
    isVirtual: z.boolean(),
  }),
  card_status_changed: define('card', 'A card was blocked, unblocked or canceled', {
    accountId: id,
    cardId: id,
    status: z.enum(CARD_STATUSES),
  }),
  card_limit_changed: define('card', "A card's limit was changed", { accountId: id, cardId: id, limitCents: cents }),

  agent_summary_requested: define('agent', 'The balance summary was requested', {
    accountId: id,
    period: z.enum(['7d', '30d', 'month']),
    source: answerSource,
    hasQuestion: z.boolean(),
  }),
  statement_agent_question_asked: define('agent', 'A question was asked in the statement chat', {
    accountId: id,
    source: answerSource,
    turn: count,
  }),
  // "interaction" and not "agent": only Amplitude gets this one.
  agent_feedback_given: define('interaction', 'A chat answer got a thumbs up or down', {
    accountId: id,
    agent: z.enum(['statement-chat']),
    value: z.enum(['up', 'down']),
  }),
};
