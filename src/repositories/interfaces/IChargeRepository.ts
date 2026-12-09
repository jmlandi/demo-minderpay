/**
 * What it is: contract of the charge repository.
 * Why it exists: ChargeService depends on this contract, not on SQLite.
 * Used by: ChargeService and the agent (merchant's pending charges).
 */
import type { Charge } from '../../domain/entities/Charge.ts';
import type { ChargeStatus } from '../../domain/enums.ts';
import type { Page, PageRequest } from './Pagination.ts';

export interface ChargeFilter {
  accountId?: string;
  status?: ChargeStatus;
}

export interface IChargeRepository {
  findById(id: string): Charge | null;
  list(filter: ChargeFilter, page: PageRequest): Page<Charge>;
  insert(charge: Charge): void;
  update(charge: Charge): void;
}
