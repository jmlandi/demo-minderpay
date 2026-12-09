/**
 * What it is: domain errors (broken business rules, resource not found, etc.).
 * Why it exists: the Service throws a meaningful error ("insufficient balance") without knowing about HTTP.
 *   Whoever turns the error into an HTTP status is the errorHandler middleware (web layer).
 *   The codes are a closed list (`ErrorCode`): the screens translate the message by code, and
 *   TypeScript warns if a new code has no translation in the dictionaries (src/i18n/).
 * Used by: entities, value objects and services.
 */

/** All app error codes (they appear in the API JSON and drive the translation on screens). */
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'INSUFFICIENT_FUNDS',
  'IDEMPOTENCY_KEY_REUSED',
  'ACCOUNT_HAS_BALANCE',
  'ACCOUNT_NOT_ACTIVE',
  'ACCOUNT_CLOSED',
  'CUSTOMER_ALREADY_HAS_ACCOUNT',
  'DOCUMENT_ALREADY_EXISTS',
  'CUSTOMER_HAS_OPEN_ACCOUNT',
  'CUSTOMER_HAS_HISTORY',
  'CARD_HAS_NO_LIMIT',
  'LIMIT_BELOW_USAGE',
  'CARD_NOT_ACTIVE',
  'CREDIT_LIMIT_EXCEEDED',
  'CARD_CANCELED',
  'CHARGE_INVALID_STATUS',
  'FEE_EXCEEDS_AMOUNT',
  'ALREADY_REVERSED',
  'NOT_REVERSIBLE',
  'PIX_KEY_NOT_OWNED',
  'PIX_KEY_ALREADY_EXISTS',
  'PIX_KEY_LIMIT',
  'PIX_SAME_ACCOUNT',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/**
 * Reasons for a ValidationError. The code in the API stays "VALIDATION_ERROR";
 * the reason lets the screen show the right message in the chosen language.
 */
export const VALIDATION_REASONS = [
  'INVALID_INPUT',
  'INVALID_CENTS',
  'NEGATIVE_AMOUNT',
  'INVALID_DOCUMENT',
  'INVALID_EMAIL_KEY',
  'INVALID_PHONE_KEY',
  'INVALID_INSTALLMENTS',
  'INSTALLMENTS_NOT_ALLOWED',
  'CREDIT_CARD_NEEDS_LIMIT',
  'DEBIT_NOT_INSTALLABLE',
  'KIND_DIRECTION_MISMATCH',
] as const;
export type ValidationReason = (typeof VALIDATION_REASONS)[number];

/** Base error: every business error has a stable `code` (useful for the front end and for analytics). */
export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** Malformed input (e.g., CPF with a wrong check digit). Becomes HTTP 400. */
export class ValidationError extends DomainError {
  constructor(
    readonly reason: ValidationReason,
    message: string,
    details?: unknown,
  ) {
    super('VALIDATION_ERROR', message, details);
  }
}

/** The requested resource does not exist. Becomes HTTP 404. */
export class NotFoundError extends DomainError {
  constructor(resource: string, id: string) {
    super('NOT_FOUND', `${resource} não encontrado(a): ${id}`);
  }
}

/** Conflict with the current state (e.g., document already registered). Becomes HTTP 409. */
export class ConflictError extends DomainError {
  constructor(code: ErrorCode, message: string) {
    super(code, message);
  }
}

/** A business rule blocks the operation (e.g., closing an account with a balance). Becomes HTTP 422. */
export class BusinessRuleError extends DomainError {}

/** Classic business rule case: there isn't enough balance for the requested outflow. */
export class InsufficientFundsError extends BusinessRuleError {
  constructor() {
    super('INSUFFICIENT_FUNDS', 'Saldo insuficiente para esta operação.');
  }
}

/** The same Idempotency-Key was reused for a different operation. Becomes HTTP 409. */
export class IdempotencyKeyReusedError extends ConflictError {
  constructor() {
    super('IDEMPOTENCY_KEY_REUSED', 'Esta Idempotency-Key já foi usada em outra operação.');
  }
}
