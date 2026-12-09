/**
 * What it is: contract (interface) of the account repository.
 * Why it exists: AccountService only knows this contract; the SQL is hidden in the implementation.
 * Used by: AccountService and CustomerService; implemented by SqliteAccountRepository and by the fake.
 */
import type { Account } from '../../domain/entities/Account.ts';
import type { Page, PageRequest } from './Pagination.ts';

/** Optional filters for listing accounts. */
export interface AccountFilter {
  customerId?: string;
}

export interface IAccountRepository {
  findById(id: string): Account | null;
  listByCustomer(customerId: string): Account[];
  list(filter: AccountFilter, page: PageRequest): Page<Account>;
  /** How many accounts already exist — used to generate the next account number. */
  count(): number;
  insert(account: Account): void;
  update(account: Account): void;
}
