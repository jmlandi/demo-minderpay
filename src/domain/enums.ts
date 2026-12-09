/**
 * What it is: closed lists of domain values (customer types, account statuses, etc.).
 * Why it exists: a single place for the allowed values; TypeScript and Zod reuse them from here.
 * Used by: entities, validators and repositories.
 */

/** PF = individual (CPF); PJ = legal entity / company (CNPJ). */
export const CUSTOMER_TYPES = ['PF', 'PJ'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

/** Account lifecycle: ACTIVE ⇄ BLOCKED → CLOSED (a closed account never reopens). */
export const ACCOUNT_STATUSES = ['ACTIVE', 'BLOCKED', 'CLOSED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/** Entry types in the ledger (statement). */
export const TRANSACTION_TYPES = [
  'PIX_IN',
  'PIX_OUT',
  'CARD_PURCHASE',
  'CHARGE_SETTLEMENT',
  'FEE',
  'REVERSAL',
  'DEPOSIT',
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

/**
 * INCOME kinds: what brought money into the account. They are stored on each entry (`kind`)
 * and the screen shows the name from the language dictionary — so "Salário" becomes "Salary" without translating data.
 */
export const INCOME_KINDS = [
  'SALARY',
  'PIX_RECEIVED',
  'SALE',
  'DEPOSIT',
  'CAPITAL_CONTRIBUTION',
  'BILL_SPLIT',
  'FEE_REFUND',
] as const;
export type IncomeKind = (typeof INCOME_KINDS)[number];

/** EXPENSE kinds: where the money went. */
export const EXPENSE_KINDS = [
  'PIX_SENT',
  'CARD_PURCHASE',
  'RENT',
  'ELECTRICITY_BILL',
  'INTERNET_BILL',
  'SUPPLIER_PAYMENT',
  'SALE_FEE',
  'CUSTOMER_REFUND',
] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number];

/** All entry kinds. A reversal (REVERSAL) can be money in or money out (it is the opposite of the original). */
export const TRANSACTION_KINDS = [...INCOME_KINDS, ...EXPENSE_KINDS, 'REVERSAL'] as const;
export type TransactionKind = (typeof TRANSACTION_KINDS)[number];

/** Default entry kind for each technical ledger type (when whoever records it doesn't say). */
export const DEFAULT_KIND_BY_TYPE: Record<TransactionType, TransactionKind> = {
  PIX_IN: 'PIX_RECEIVED',
  PIX_OUT: 'PIX_SENT',
  CARD_PURCHASE: 'CARD_PURCHASE',
  CHARGE_SETTLEMENT: 'SALE',
  FEE: 'SALE_FEE',
  REVERSAL: 'REVERSAL',
  DEPOSIT: 'DEPOSIT',
};

/** Does the kind match the direction? Income only with CREDIT, expenses only with DEBIT; reversal with both. */
export function kindMatchesDirection(kind: TransactionKind, direction: TransactionDirection): boolean {
  if (kind === 'REVERSAL') return true;
  const isIncome = INCOME_KINDS.some((income) => income === kind);
  return isIncome === (direction === 'CREDIT');
}

/** CREDIT = money comes into the account; DEBIT = money goes out. */
export const TRANSACTION_DIRECTIONS = ['CREDIT', 'DEBIT'] as const;
export type TransactionDirection = (typeof TRANSACTION_DIRECTIONS)[number];

/** REVERSED is not stored: it is derived at read time when a reversal points to the transaction. */
export const TRANSACTION_STATUSES = ['PENDING', 'COMPLETED', 'FAILED', 'REVERSED'] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

/** Spending/income categories used in the statement and in the agent's summary. */
export const TRANSACTION_CATEGORIES = [
  'FOOD',
  'TRANSPORT',
  'HOUSING',
  'LEISURE',
  'HEALTH',
  'SHOPPING',
  'SERVICES',
  'EDUCATION',
  'TRANSFERS',
  'INCOME',
  'SALES',
  'FEES',
  'OTHER',
] as const;
export type TransactionCategory = (typeof TRANSACTION_CATEGORIES)[number];

/** Pix key types accepted by the Central Bank. */
export const PIX_KEY_TYPES = ['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'RANDOM'] as const;
export type PixKeyType = (typeof PIX_KEY_TYPES)[number];

/** Debit card (takes from the balance) or credit card (uses the limit). */
export const CARD_KINDS = ['DEBIT', 'CREDIT'] as const;
export type CardKind = (typeof CARD_KINDS)[number];

export const CARD_BRANDS = ['MASTERCARD', 'VISA', 'ELO'] as const;
export type CardBrand = (typeof CARD_BRANDS)[number];

/** ACTIVE ⇄ BLOCKED → CANCELED (a canceled card never comes back). */
export const CARD_STATUSES = ['ACTIVE', 'BLOCKED', 'CANCELED'] as const;
export type CardStatus = (typeof CARD_STATUSES)[number];

/** Merchant charge methods (card-machine / payment-link style). */
export const CHARGE_METHODS = ['PIX', 'DEBIT', 'CREDIT', 'PAYMENT_LINK'] as const;
export type ChargeMethod = (typeof CHARGE_METHODS)[number];

/** PENDING → PAID → REFUNDED, or PENDING → CANCELED. */
export const CHARGE_STATUSES = ['PENDING', 'PAID', 'CANCELED', 'REFUNDED'] as const;
export type ChargeStatus = (typeof CHARGE_STATUSES)[number];

/** Allowed installments: from 1x to 12x. */
export const MIN_INSTALLMENTS = 1;
export const MAX_INSTALLMENTS = 12;
