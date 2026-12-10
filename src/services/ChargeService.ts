/**
 * What it is: merchant charges (Stone / InfinitePay style) — create, change, cancel, pay and refund.
 * Why it exists: orchestrates charge + fees + ledger. On payment, the gross amount comes in (CHARGE_SETTLEMENT)
 *   and the fee goes out (FEE), together in one atomic operation; the merchant keeps the net.
 * Used by: charge controllers (API and screen) and the agent (pending charges).
 */
import type { IAnalyticsTracker } from '../analytics/IAnalyticsTracker.ts';
import { Charge, type ChargeTerms, validateChargeTerms } from '../domain/entities/Charge.ts';
import type { ChargeMethod } from '../domain/enums.ts';
import { BusinessRuleError, IdempotencyKeyReusedError, NotFoundError } from '../domain/errors.ts';
import { Money } from '../domain/value-objects/Money.ts';
import type { IAccountRepository } from '../repositories/interfaces/IAccountRepository.ts';
import type { ChargeFilter, IChargeRepository } from '../repositories/interfaces/IChargeRepository.ts';
import type { IUnitOfWork } from '../repositories/interfaces/IUnitOfWork.ts';
import type { Page, PageRequest } from '../repositories/interfaces/Pagination.ts';
import type { FeeCalculatorRegistry } from './fees/FeeCalculatorRegistry.ts';
import type { LedgerService } from './LedgerService.ts';

export interface ChargeRequest {
  amountCents: number;
  method: ChargeMethod;
  installments: number;
  description: string;
}

/** Fee simulation: what the merchant sees before confirming the charge. */
export interface ChargeQuote {
  amountCents: number;
  feeCents: number;
  netAmountCents: number;
}

export class ChargeService {
  constructor(
    private readonly charges: IChargeRepository,
    private readonly accounts: IAccountRepository,
    private readonly ledger: LedgerService,
    private readonly unitOfWork: IUnitOfWork,
    private readonly fees: FeeCalculatorRegistry,
    private readonly analytics: IAnalyticsTracker,
  ) {}

  /** Calculates fee and net without creating anything (shown on screen before confirming). */
  quote(request: Omit<ChargeRequest, 'description'>): ChargeQuote {
    const terms = toTerms(request);
    const fee = this.fees.feeFor(terms.method, terms.amount, terms.installments);
    validateChargeTerms(terms, fee); // same rules as creation: the simulation never shows something impossible
    return { amountCents: terms.amount.cents, feeCents: fee.cents, netAmountCents: terms.amount.cents - fee.cents };
  }

  /** Lists charges (optional account and status filters). */
  list(filter: ChargeFilter, page: PageRequest): Page<Charge> {
    return this.charges.list(filter, page);
  }

  /** Finds a charge or throws NotFoundError. */
  getById(id: string): Charge {
    const charge = this.charges.findById(id);
    if (!charge) throw new NotFoundError('Cobrança', id);
    return charge;
  }

  /** Creates a pending charge for the merchant's account. */
  create(accountId: string, request: ChargeRequest): Charge {
    const account = this.accounts.findById(accountId);
    if (!account) throw new NotFoundError('Conta', accountId);
    if (!account.isOpen()) throw new BusinessRuleError('ACCOUNT_CLOSED', 'Esta conta está encerrada.');

    const terms = toTerms(request);
    const charge = Charge.create(accountId, terms, this.feeFor(terms), request.description);
    this.charges.insert(charge);
    this.analytics.track('charge_created', chargeProperties(charge));
    return charge;
  }

  /** Changes a pending charge; missing fields keep their current value and the fee is recalculated. */
  revise(id: string, changes: Partial<ChargeRequest>): Charge {
    const charge = this.getById(id);
    const terms = toTerms({
      amountCents: changes.amountCents ?? charge.amount.cents,
      method: changes.method ?? charge.method,
      installments: changes.installments ?? charge.installments,
    });
    charge.revise(terms, this.feeFor(terms), changes.description ?? charge.description);
    this.charges.update(charge);
    return charge;
  }

  /** Cancels a pending charge ("delete" = cancel). */
  cancel(id: string): Charge {
    const charge = this.getById(id);
    charge.cancel();
    this.charges.update(charge);
    this.analytics.track('charge_canceled', chargeProperties(charge));
    return charge;
  }

  /**
   * Simulates the buyer's payment. Atomically: credits the gross amount, debits the fee
   * and marks the charge as paid. Idempotent by Idempotency-Key.
   */
  pay(id: string, idempotencyKey: string): Charge {
    const charge = this.getById(id);
    const replay = this.ledger.findIdempotent(idempotencyKey, {
      accountId: charge.accountId,
      type: 'CHARGE_SETTLEMENT',
      amountCents: charge.amount.cents,
    });
    if (replay) {
      if (replay.id !== charge.settlementTransactionId) throw new IdempotencyKeyReusedError();
      return charge;
    }
    charge.ensureStatus('PENDING');

    this.unitOfWork.run(() => {
      const settlement = this.ledger.record({
        accountId: charge.accountId,
        type: 'CHARGE_SETTLEMENT',
        direction: 'CREDIT',
        amount: charge.amount,
        category: 'SALES',
        kind: 'SALE',
        description: charge.description,
        idempotencyKey,
      });
      const feeTransaction = charge.fee.isZero()
        ? null
        : this.ledger.record({
            accountId: charge.accountId,
            type: 'FEE',
            direction: 'DEBIT',
            amount: charge.fee,
            category: 'FEES',
            kind: 'SALE_FEE',
            description: charge.description,
            relatedTransactionId: settlement.id,
          });
      charge.markPaid(settlement.id, feeTransaction?.id ?? null);
      this.charges.update(charge);
    });

    this.analytics.track('charge_paid', { ...chargeProperties(charge), feeCents: charge.fee.cents });
    return charge;
  }

  /**
   * Refunds a paid charge: reverses the fee (back to the merchant) and then the gross amount
   * (out of the merchant). In this order, the merchant only needs the net amount in balance.
   */
  refund(id: string, idempotencyKey: string): Charge {
    const charge = this.getById(id);
    const replay = this.ledger.findIdempotent(idempotencyKey, {
      accountId: charge.accountId,
      type: 'REVERSAL',
      amountCents: charge.amount.cents,
    });
    if (replay) {
      if (replay.relatedTransactionId !== charge.settlementTransactionId) throw new IdempotencyKeyReusedError();
      return charge;
    }
    charge.ensureStatus('PAID');

    this.unitOfWork.run(() => {
      if (charge.feeTransactionId) {
        this.ledger.record({
          accountId: charge.accountId,
          type: 'REVERSAL',
          direction: 'CREDIT',
          amount: charge.fee,
          category: 'FEES',
          kind: 'FEE_REFUND',
          description: charge.description,
          relatedTransactionId: charge.feeTransactionId,
        });
      }
      this.ledger.record({
        accountId: charge.accountId,
        type: 'REVERSAL',
        direction: 'DEBIT',
        amount: charge.amount,
        category: 'SALES',
        kind: 'CUSTOMER_REFUND',
        description: charge.description,
        idempotencyKey,
        relatedTransactionId: charge.settlementTransactionId,
      });
      charge.markRefunded();
      this.charges.update(charge);
    });
    this.analytics.track('charge_refunded', chargeProperties(charge));
    return charge;
  }

  private feeFor(terms: ChargeTerms): Money {
    return this.fees.feeFor(terms.method, terms.amount, terms.installments);
  }
}

/** What every charge event carries (no description: it is free text). */
function chargeProperties(charge: Charge) {
  return {
    chargeId: charge.id,
    accountId: charge.accountId,
    method: charge.method,
    installments: charge.installments,
    amountCents: charge.amount.cents,
  };
}

function toTerms(request: Omit<ChargeRequest, 'description'>): ChargeTerms {
  return { amount: Money.fromCents(request.amountCents), method: request.method, installments: request.installments };
}
