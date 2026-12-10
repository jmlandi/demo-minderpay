/**
 * What it is: Pix transfer.
 * Why it exists: orchestrates the Pix — finds the destination by key, debits the source and, if the destination
 *   is an account of this bank, credits the recipient in the SAME atomic operation.
 * Used by: Pix controllers (API and screen).
 */
import type { IAnalyticsTracker } from '../analytics/IAnalyticsTracker.ts';
import type { Account } from '../domain/entities/Account.ts';
import type { Transaction } from '../domain/entities/Transaction.ts';
import type { PixKeyType } from '../domain/enums.ts';
import { BusinessRuleError, DomainError, NotFoundError } from '../domain/errors.ts';
import type { Money } from '../domain/value-objects/Money.ts';
import { PixKeyValue } from '../domain/value-objects/PixKeyValue.ts';
import type { IAccountRepository } from '../repositories/interfaces/IAccountRepository.ts';
import type { ICustomerRepository } from '../repositories/interfaces/ICustomerRepository.ts';
import type { IPixKeyRepository } from '../repositories/interfaces/IPixKeyRepository.ts';
import type { IUnitOfWork } from '../repositories/interfaces/IUnitOfWork.ts';
import type { LedgerService } from './LedgerService.ts';

export interface PixTransferInput {
  fromAccountId: string;
  pixKey: string;
  amount: Money;
  description: string;
  idempotencyKey: string;
}

/** Who will receive the Pix — used on the confirmation screen before sending. */
export interface PixRecipientPreview {
  /** Holder's name; null when the key belongs to another institution (the screen shows a translated text). */
  name: string | null;
  keyType: PixKeyType;
  keyValue: string;
  isInternal: boolean;
}

export class PixService {
  constructor(
    private readonly accounts: IAccountRepository,
    private readonly customers: ICustomerRepository,
    private readonly pixKeys: IPixKeyRepository,
    private readonly ledger: LedgerService,
    private readonly unitOfWork: IUnitOfWork,
    private readonly analytics: IAnalyticsTracker,
  ) {}

  /** Shows who the key points to, without moving money (screen confirmation step). */
  previewRecipient(rawKey: string): PixRecipientPreview {
    const keyValue = PixKeyValue.detect(rawKey);
    const destination = this.findInternalDestination(keyValue);
    return {
      name: destination?.holderName ?? null,
      keyType: keyValue.type,
      keyValue: keyValue.value,
      isInternal: destination !== null,
    };
  }

  /**
   * Sends a Pix. Idempotent: repeating the request with the same Idempotency-Key returns
   * the original transaction, without debiting again. Returns the outgoing entry (PIX_OUT).
   */
  transfer(input: PixTransferInput): Transaction {
    const replay = this.ledger.findIdempotent(input.idempotencyKey, {
      accountId: input.fromAccountId,
      type: 'PIX_OUT',
      amountCents: input.amount.cents,
    });
    if (replay) return replay;

    try {
      return this.send(input);
    } catch (error) {
      if (error instanceof DomainError) {
        this.analytics.track('pix_failed', {
          accountId: input.fromAccountId,
          amountCents: input.amount.cents,
          reason: error.code,
        });
      }
      throw error;
    }
  }

  /** The transfer itself, once we know it is not a repeated request. */
  private send(input: PixTransferInput): Transaction {
    const source = this.accounts.findById(input.fromAccountId);
    if (!source) throw new NotFoundError('Conta', input.fromAccountId);

    const destination = this.findInternalDestination(PixKeyValue.detect(input.pixKey));
    if (destination?.account.id === source.id) {
      throw new BusinessRuleError('PIX_SAME_ACCOUNT', 'Não é possível enviar Pix para a própria conta.');
    }

    const sent = destination
      ? this.transferInternally(source, destination, input)
      : this.transferExternally(source, input);

    // Events only after everything was stored successfully.
    this.analytics.track('pix_sent', {
      accountId: source.id,
      transactionId: sent.id,
      amountCents: input.amount.cents,
      isInternal: destination !== null,
    });
    if (destination) {
      this.analytics.track('pix_received', { accountId: destination.account.id, amountCents: input.amount.cents });
    }
    return sent;
  }

  /** Destination in this bank: debits the source and credits the destination together (or neither). */
  private transferInternally(source: Account, destination: InternalDestination, input: PixTransferInput) {
    const senderName = this.customers.findById(source.customerId)?.name ?? null;
    return this.unitOfWork.run(() => {
      const sent = this.ledger.record({
        accountId: source.id,
        type: 'PIX_OUT',
        direction: 'DEBIT',
        amount: input.amount,
        category: 'TRANSFERS',
        description: input.description,
        counterpartyName: destination.holderName,
        idempotencyKey: input.idempotencyKey,
      });
      this.ledger.record({
        accountId: destination.account.id,
        type: 'PIX_IN',
        direction: 'CREDIT',
        amount: input.amount,
        category: 'TRANSFERS',
        description: input.description,
        counterpartyName: senderName,
        relatedTransactionId: sent.id,
      });
      return sent;
    });
  }

  /** Destination in another bank (simulated): we only debit the source. */
  private transferExternally(source: Account, input: PixTransferInput) {
    return this.ledger.record({
      accountId: source.id,
      type: 'PIX_OUT',
      direction: 'DEBIT',
      amount: input.amount,
      category: 'TRANSFERS',
      description: input.description,
      // No name: we don't know who the holder is at the other bank. The screen shows the kind ("Pix sent").
      counterpartyName: null,
      idempotencyKey: input.idempotencyKey,
    });
  }

  /** Looks for the key among the ones registered here; null = key from another institution. */
  private findInternalDestination(keyValue: PixKeyValue): InternalDestination | null {
    const key = this.pixKeys.findByValue(keyValue.value);
    if (!key) return null;
    const account = this.accounts.findById(key.accountId);
    if (!account || !account.isOpen()) return null;
    const holder = this.customers.findById(account.customerId);
    return holder ? { account, holderName: holder.name } : null;
  }
}

interface InternalDestination {
  account: Account;
  holderName: string;
}
