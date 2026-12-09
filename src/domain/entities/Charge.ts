/**
 * What it is: Charge entity — the merchant charges a customer (Pix, debit, credit or payment link).
 * Why it exists: holds the charge lifecycle and the rule "gross = fee + net".
 *   PENDING → PAID → REFUNDED, or PENDING → CANCELED.
 *   When the payment is approved, the amount lands in the account on the same day (D+0) in the demo.
 *   Product phase 2: with "receivables", each installment would land on a future date (D+30, D+60...).
 * Used by: ChargeService.
 */
import { randomUUID } from 'node:crypto';
import { type ChargeMethod, type ChargeStatus, MAX_INSTALLMENTS, MIN_INSTALLMENTS } from '../enums.ts';
import { BusinessRuleError, ConflictError, ValidationError } from '../errors.ts';
import type { Money } from '../value-objects/Money.ts';

/** Only credit card (directly or via link) can be split into installments. */
const METHODS_WITH_INSTALLMENTS: readonly ChargeMethod[] = ['CREDIT', 'PAYMENT_LINK'];

export interface ChargeProps {
  id: string;
  accountId: string;
  amount: Money;
  method: ChargeMethod;
  installments: number;
  fee: Money;
  netAmount: Money;
  status: ChargeStatus;
  description: string;
  paidAt: string | null;
  settlementTransactionId: string | null;
  feeTransactionId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Commercial terms of a charge: amount, payment method and installments. */
export interface ChargeTerms {
  amount: Money;
  method: ChargeMethod;
  installments: number;
}

export interface ChargeJson
  extends Omit<ChargeProps, 'amount' | 'fee' | 'netAmount'> {
  amountCents: number;
  feeCents: number;
  netAmountCents: number;
}

export class Charge {
  private constructor(private props: ChargeProps) {}

  /** Creates a pending charge. The fee comes calculated by the service (strategy per method). */
  static create(accountId: string, terms: ChargeTerms, fee: Money, description: string): Charge {
    validateChargeTerms(terms, fee);
    const now = new Date().toISOString();
    return new Charge({
      id: randomUUID(),
      accountId,
      ...terms,
      fee,
      netAmount: terms.amount.subtract(fee),
      status: 'PENDING',
      description,
      paidAt: null,
      settlementTransactionId: null,
      feeTransactionId: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  /** Rebuilds a charge read from the database. */
  static restore(props: ChargeProps): Charge {
    return new Charge(props);
  }

  get id(): string {
    return this.props.id;
  }
  get accountId(): string {
    return this.props.accountId;
  }
  get amount(): Money {
    return this.props.amount;
  }
  get method(): ChargeMethod {
    return this.props.method;
  }
  get installments(): number {
    return this.props.installments;
  }
  get fee(): Money {
    return this.props.fee;
  }
  get netAmount(): Money {
    return this.props.netAmount;
  }
  get status(): ChargeStatus {
    return this.props.status;
  }
  get description(): string {
    return this.props.description;
  }
  get paidAt(): string | null {
    return this.props.paidAt;
  }
  get settlementTransactionId(): string | null {
    return this.props.settlementTransactionId;
  }
  get feeTransactionId(): string | null {
    return this.props.feeTransactionId;
  }
  get createdAt(): string {
    return this.props.createdAt;
  }
  get updatedAt(): string {
    return this.props.updatedAt;
  }

  /** Changes terms or description. Only while pending; the fee is recalculated by the service. */
  revise(terms: ChargeTerms, fee: Money, description: string): void {
    this.ensureStatus('PENDING');
    validateChargeTerms(terms, fee);
    this.update({ ...terms, fee, netAmount: terms.amount.subtract(fee), description });
  }

  /** Cancels a charge that hasn't been paid yet. */
  cancel(): void {
    this.ensureStatus('PENDING');
    this.update({ status: 'CANCELED' });
  }

  /** Marks as paid, keeping the ledger entries (gross amount and fee). */
  markPaid(settlementTransactionId: string, feeTransactionId: string | null): void {
    this.ensureStatus('PENDING');
    this.update({
      status: 'PAID',
      paidAt: new Date().toISOString(),
      settlementTransactionId,
      feeTransactionId,
    });
  }

  /** Marks as refunded (the money has already been returned by the ledger). */
  markRefunded(): void {
    this.ensureStatus('PAID');
    this.update({ status: 'REFUNDED' });
  }

  /** Ensures the expected status; otherwise, conflict (409) with a clear message. */
  ensureStatus(expected: ChargeStatus): void {
    if (this.props.status !== expected) {
      throw new ConflictError(
        'CHARGE_INVALID_STATUS',
        `Operação permitida só para cobranças ${expected}; esta está ${this.props.status}.`,
      );
    }
  }

  toJSON(): ChargeJson {
    const { amount, fee, netAmount, ...rest } = this.props;
    return { ...rest, amountCents: amount.cents, feeCents: fee.cents, netAmountCents: netAmount.cents };
  }

  private update(changes: Partial<ChargeProps>): void {
    this.props = { ...this.props, ...changes, updatedAt: new Date().toISOString() };
  }
}

/** Terms rules: 1 to 12 installments, only credit/link can be split and the fee can't exceed the amount. */
export function validateChargeTerms(terms: ChargeTerms, fee: Money): void {
  if (terms.installments < MIN_INSTALLMENTS || terms.installments > MAX_INSTALLMENTS) {
    throw new ValidationError('INVALID_INSTALLMENTS', `Parcelas devem estar entre ${MIN_INSTALLMENTS} e ${MAX_INSTALLMENTS}.`);
  }
  if (terms.installments > MIN_INSTALLMENTS && !METHODS_WITH_INSTALLMENTS.includes(terms.method)) {
    throw new ValidationError('INSTALLMENTS_NOT_ALLOWED', 'Só crédito e link de pagamento podem ser parcelados.');
  }
  if (terms.amount.isLessThan(fee)) {
    throw new BusinessRuleError('FEE_EXCEEDS_AMOUNT', 'A taxa não pode ser maior que o valor da cobrança.');
  }
}
