/**
 * What it is: account business rules (open, block/unblock, close, check balance).
 * Why it exists: decides what can happen to an account; knows neither HTTP nor SQL.
 *   Note: this service does NOT move balance — that's exclusive to LedgerService (Phase 2).
 * Used by: account controllers (API and web).
 */
import type { IAnalyticsTracker } from '../analytics/IAnalyticsTracker.ts';
import { Account } from '../domain/entities/Account.ts';
import { ConflictError, NotFoundError } from '../domain/errors.ts';
import type { AccountFilter, IAccountRepository } from '../repositories/interfaces/IAccountRepository.ts';
import type { ICustomerRepository } from '../repositories/interfaces/ICustomerRepository.ts';
import type { Page, PageRequest } from '../repositories/interfaces/Pagination.ts';

/** Statuses that can be set via PATCH. Closing is a different operation (DELETE). */
export type ChangeableAccountStatus = 'ACTIVE' | 'BLOCKED';

/** Balance query response. */
export interface BalanceView {
  accountId: string;
  balanceCents: number;
  asOf: string;
}

/** Number of digits of the account number (without the check digit). */
const ACCOUNT_NUMBER_DIGITS = 6;
const CHECK_DIGIT_MODULUS = 10;

export class AccountService {
  constructor(
    private readonly accounts: IAccountRepository,
    private readonly customers: ICustomerRepository,
    private readonly analytics: IAnalyticsTracker,
  ) {}

  /** Lists accounts in pages, with an optional customer filter. */
  list(filter: AccountFilter, page: PageRequest): Page<Account> {
    return this.accounts.list(filter, page);
  }

  /** Finds an account or throws NotFoundError. */
  getById(id: string): Account {
    const account = this.accounts.findById(id);
    if (!account) throw new NotFoundError('Conta', id);
    return account;
  }

  /** Opens an account for an existing customer. Demo rule: at most one open account per customer. */
  open(customerId: string): Account {
    const customer = this.customers.findById(customerId);
    if (!customer) throw new NotFoundError('Cliente', customerId);

    const hasOpenAccount = this.accounts.listByCustomer(customerId).some((account) => account.isOpen());
    if (hasOpenAccount) {
      throw new ConflictError('CUSTOMER_ALREADY_HAS_ACCOUNT', 'Este cliente já tem uma conta aberta.');
    }

    const account = Account.open(customerId, this.nextAccountNumber());
    this.accounts.insert(account);
    // No personal data: only ids and the customer type.
    this.analytics.track('account_created', { accountId: account.id, customerType: customer.type });
    return account;
  }

  /** Blocks or unblocks the account. */
  changeStatus(id: string, status: ChangeableAccountStatus): Account {
    const account = this.getById(id);
    if (status === 'BLOCKED') account.block();
    if (status === 'ACTIVE') account.activate();
    this.accounts.update(account);
    this.analytics.track('account_status_changed', { accountId: account.id, status: account.status });
    return account;
  }

  /** "Deleting" an account = closing it. The record stays, to preserve history. */
  close(id: string): Account {
    const account = this.getById(id);
    account.close();
    this.accounts.update(account);
    this.analytics.track('account_status_changed', { accountId: account.id, status: account.status });
    return account;
  }

  /** Current account balance (in cents). */
  getBalance(id: string): BalanceView {
    const account = this.getById(id);
    return { accountId: account.id, balanceCents: account.balance.cents, asOf: new Date().toISOString() };
  }

  /** Generates "000123-4": sequential number + a simple check digit (sum of digits mod 10). */
  private nextAccountNumber(): string {
    const base = String(this.accounts.count() + 1).padStart(ACCOUNT_NUMBER_DIGITS, '0');
    const digitSum = [...base].reduce((sum, digit) => sum + Number(digit), 0);
    return `${base}-${digitSum % CHECK_DIGIT_MODULUS}`;
  }
}
