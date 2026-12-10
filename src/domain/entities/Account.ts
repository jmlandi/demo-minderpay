/**
 * What it is: Account entity — the digital account (Nubank style) with branch, number and balance.
 * Why it exists: protects the account rules: balance never negative, which status changes
 *   are allowed and when it can be closed.
 * Used by: AccountService (status/closing) and LedgerService (balance, from Phase 2 on).
 */
import { randomUUID } from 'node:crypto';
import type { AccountStatus } from '../enums.ts';
import { BusinessRuleError, InsufficientFundsError } from '../errors.ts';
import { Money } from '../value-objects/Money.ts';

/** Single branch of the fictional bank. */
export const DEFAULT_BRANCH = '0001';

export interface AccountProps {
  id: string;
  customerId: string;
  branch: string;
  number: string;
  status: AccountStatus;
  balance: Money;
  createdAt: string;
  updatedAt: string;
}

export interface AccountJson {
  id: string;
  customerId: string;
  branch: string;
  number: string;
  status: AccountStatus;
  balanceCents: number;
  createdAt: string;
  updatedAt: string;
}

export class Account {
  private constructor(private props: AccountProps) {}

  /** Opens a new account for the customer: it starts active and with a zero balance. */
  static open(customerId: string, number: string): Account {
    const now = new Date().toISOString();
    return new Account({
      id: randomUUID(),
      customerId,
      branch: DEFAULT_BRANCH,
      number,
      status: 'ACTIVE',
      balance: Money.zero(),
      createdAt: now,
      updatedAt: now,
    });
  }

  /** Rebuilds an account read from the database. */
  static restore(props: AccountProps): Account {
    return new Account(props);
  }

  get id(): string {
    return this.props.id;
  }

  get customerId(): string {
    return this.props.customerId;
  }

  get number(): string {
    return this.props.number;
  }

  get branch(): string {
    return this.props.branch;
  }

  get status(): AccountStatus {
    return this.props.status;
  }

  get balance(): Money {
    return this.props.balance;
  }

  get createdAt(): string {
    return this.props.createdAt;
  }

  get updatedAt(): string {
    return this.props.updatedAt;
  }

  /** "Open" account = any status other than closed (includes blocked). */
  isOpen(): boolean {
    return this.props.status !== 'CLOSED';
  }

  /** Blocks the account (e.g., suspected fraud). A blocked account can't send money out. */
  block(): void {
    this.ensureNotClosed();
    this.setStatus('BLOCKED');
  }

  /** Unblocks the account, going back to ACTIVE. */
  activate(): void {
    this.ensureNotClosed();
    this.setStatus('ACTIVE');
  }

  /** Closes the account. Only possible with a zero balance, so nobody "loses" money. */
  close(): void {
    this.ensureNotClosed();
    if (!this.props.balance.isZero()) {
      throw new BusinessRuleError('ACCOUNT_HAS_BALANCE', 'Só é possível encerrar uma conta com saldo zero.');
    }
    this.setStatus('CLOSED');
  }

  /**
   * Adds an amount to the balance. Only LedgerService should call it, always together with recording
   * the transaction in the statement — never change the balance "on the side".
   */
  credit(amount: Money): void {
    this.ensureNotClosed();
    this.setBalance(this.props.balance.add(amount));
  }

  /** Money can only go out (balance or card) while the account is ACTIVE; blocked and closed ones are rejected. */
  ensureActive(): void {
    if (this.props.status !== 'ACTIVE') {
      throw new BusinessRuleError('ACCOUNT_NOT_ACTIVE', 'A conta precisa estar ativa para movimentar saídas.');
    }
  }

  /**
   * Takes an amount from the balance. Requires an active account and enough balance (the balance never goes negative).
   * Just like `credit`, only LedgerService should call it.
   */
  debit(amount: Money): void {
    this.ensureActive();
    if (this.props.balance.isLessThan(amount)) {
      throw new InsufficientFundsError();
    }
    this.setBalance(this.props.balance.subtract(amount));
  }

  /** API format: the balance comes out in integer cents. */
  toJSON(): AccountJson {
    const { balance, ...rest } = this.props;
    return { ...rest, balanceCents: balance.cents };
  }

  private ensureNotClosed(): void {
    if (this.props.status === 'CLOSED') {
      throw new BusinessRuleError('ACCOUNT_CLOSED', 'Esta conta está encerrada.');
    }
  }

  private setStatus(status: AccountStatus): void {
    this.props = { ...this.props, status, updatedAt: new Date().toISOString() };
  }

  private setBalance(balance: Money): void {
    this.props = { ...this.props, balance, updatedAt: new Date().toISOString() };
  }
}
