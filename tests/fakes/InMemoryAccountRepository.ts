/**
 * What it is: in-memory account repository, for tests.
 * Why it exists: same contract as SqliteAccountRepository, without a database.
 * Used by: service unit tests.
 */
import type { Account } from '../../src/domain/entities/Account.ts';
import type { AccountFilter, IAccountRepository } from '../../src/repositories/interfaces/IAccountRepository.ts';
import { offsetOf, type Page, type PageRequest } from '../../src/repositories/interfaces/Pagination.ts';

export class InMemoryAccountRepository implements IAccountRepository {
  readonly items = new Map<string, Account>();

  findById(id: string): Account | null {
    return this.items.get(id) ?? null;
  }

  listByCustomer(customerId: string): Account[] {
    return [...this.items.values()].filter((account) => account.customerId === customerId);
  }

  list(filter: AccountFilter, page: PageRequest): Page<Account> {
    const all = [...this.items.values()].filter(
      (account) => !filter.customerId || account.customerId === filter.customerId,
    );
    return { items: all.slice(offsetOf(page), offsetOf(page) + page.limit), total: all.length };
  }

  count(): number {
    return this.items.size;
  }

  insert(account: Account): void {
    this.items.set(account.id, account);
  }

  update(account: Account): void {
    this.items.set(account.id, account);
  }
}
