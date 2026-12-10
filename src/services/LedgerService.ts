/**
 * What it is: the bank's "cash book" — the ONLY service that changes balance.
 * Why it exists: every movement must (1) update the account balance and (2) record the line
 *   in the statement, together and atomically. Centralizing it here avoids a "ghost" balance with no statement.
 *   It also handles idempotency (same key = same operation) and reversals.
 * Used by: PixService, CardService, ChargeService, the dev deposit and the seed.
 */
import type { IAnalyticsTracker } from '../analytics/IAnalyticsTracker.ts';
import type { TransactionCategory, TransactionDirection, TransactionKind, TransactionType } from '../domain/enums.ts';
import { BusinessRuleError, ConflictError, IdempotencyKeyReusedError, NotFoundError } from '../domain/errors.ts';
import { Transaction } from '../domain/entities/Transaction.ts';
import type { Money } from '../domain/value-objects/Money.ts';
import type { IAccountRepository } from '../repositories/interfaces/IAccountRepository.ts';
import type { ITransactionRepository } from '../repositories/interfaces/ITransactionRepository.ts';
import type { IUnitOfWork } from '../repositories/interfaces/IUnitOfWork.ts';

/** An entry to record. The resulting balance is calculated here, not by the caller. */
export interface LedgerEntry {
  accountId: string;
  type: TransactionType;
  /** Income/expense kind (SALARY, RENT...). Without it, the `type` default applies. */
  kind?: TransactionKind;
  direction: TransactionDirection;
  amount: Money;
  category: TransactionCategory;
  /** Only the free-text detail (message, item); the kind name comes from `kind`, translated on screen. */
  description: string;
  counterpartyName?: string | null;
  idempotencyKey?: string | null;
  relatedTransactionId?: string | null;
  occurredAt?: string;
}

/** What we expect to find when an Idempotency-Key has already been used. */
export interface IdempotencyExpectation {
  accountId: string;
  type: TransactionType;
  amountCents: number;
}

export class LedgerService {
  constructor(
    private readonly accounts: IAccountRepository,
    private readonly transactions: ITransactionRepository,
    private readonly unitOfWork: IUnitOfWork,
    private readonly analytics?: IAnalyticsTracker,
  ) {}

  /**
   * Records an entry: credits/debits the account and stores the transaction, all atomically.
   * If the account has no balance, the Account entity throws InsufficientFundsError and nothing is stored.
   */
  record(entry: LedgerEntry): Transaction {
    return this.unitOfWork.run(() => {
      const account = this.accounts.findById(entry.accountId);
      if (!account) throw new NotFoundError('Conta', entry.accountId);

      if (entry.direction === 'CREDIT') account.credit(entry.amount);
      else account.debit(entry.amount);

      const transaction = Transaction.create({ ...entry, balanceAfter: account.balance });
      this.accounts.update(account);
      this.transactions.insert(transaction);
      return transaction;
    });
  }

  /**
   * Idempotency: if this key has already been used, returns the original transaction (without repeating the operation).
   * If it was used for something else (another account, amount or type), it's a 409 error.
   * Reference: https://docs.stripe.com/api/idempotent_requests
   */
  findIdempotent(key: string, expected: IdempotencyExpectation): Transaction | null {
    const existing = this.transactions.findByIdempotencyKey(key);
    if (!existing) return null;
    const matches =
      existing.accountId === expected.accountId &&
      existing.type === expected.type &&
      existing.amount.cents === expected.amountCents;
    if (!matches) throw new IdempotencyKeyReusedError();
    return existing;
  }

  /** Simulated deposit (only to add balance in development). Idempotent. */
  deposit(accountId: string, amount: Money, description: string, idempotencyKey: string): Transaction {
    const existing = this.findIdempotent(idempotencyKey, { accountId, type: 'DEPOSIT', amountCents: amount.cents });
    if (existing) return existing;
    const deposit = this.record({
      accountId,
      type: 'DEPOSIT',
      direction: 'CREDIT',
      amount,
      category: 'INCOME',
      description,
      idempotencyKey,
    });
    this.analytics?.track('deposit_made', { accountId, transactionId: deposit.id, amountCents: amount.cents });
    return deposit;
  }

  /**
   * Reverses an entry by creating a new one, with the same amount and opposite direction (the original never changes).
   * For a Pix between accounts of this bank, the recipient's credit is reversed too, in the same operation.
   */
  reverse(transactionId: string, idempotencyKey: string): Transaction {
    const original = this.transactions.findById(transactionId);
    if (!original) throw new NotFoundError('Transação', transactionId);

    const existing = this.findIdempotent(idempotencyKey, {
      accountId: original.accountId,
      type: 'REVERSAL',
      amountCents: original.amount.cents,
    });
    if (existing) return existing;

    if (original.status === 'REVERSED') {
      throw new ConflictError('ALREADY_REVERSED', 'Esta transação já foi estornada.');
    }
    if (!original.isReversible()) {
      throw new BusinessRuleError('NOT_REVERSIBLE', 'Este tipo de transação não pode ser estornado diretamente.');
    }

    const reversal = this.unitOfWork.run(() => {
      const recorded = this.recordReversal(original, idempotencyKey);
      const linkedCredit = original.type === 'PIX_OUT' ? this.transactions.findRelated(original.id, 'PIX_IN') : null;
      if (linkedCredit) this.recordReversal(linkedCredit, null);
      return recorded;
    });
    this.analytics?.track('transaction_reversed', {
      accountId: original.accountId,
      transactionId: original.id,
      amountCents: original.amount.cents,
    });
    return reversal;
  }

  private recordReversal(original: Transaction, idempotencyKey: string | null): Transaction {
    return this.record({
      accountId: original.accountId,
      type: 'REVERSAL',
      kind: 'REVERSAL',
      direction: original.oppositeDirection(),
      amount: original.amount,
      category: original.category,
      description: original.description,
      counterpartyName: original.counterpartyName,
      idempotencyKey,
      relatedTransactionId: original.id,
    });
  }
}
