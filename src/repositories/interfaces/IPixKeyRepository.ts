/**
 * What it is: contract of the Pix key repository.
 * Why it exists: PixService finds the destination of a Pix without knowing how keys are stored.
 * Used by: PixKeyService and PixService.
 */
import type { PixKey } from '../../domain/entities/PixKey.ts';
import type { PixKeyType } from '../../domain/enums.ts';

export interface IPixKeyRepository {
  findById(id: string): PixKey | null;
  findByValue(value: string): PixKey | null;
  listByAccount(accountId: string): PixKey[];
  /** All keys of a type (e.g., EMAIL), across all accounts. */
  listByType(keyType: PixKeyType): PixKey[];
  insert(key: PixKey): void;
  delete(id: string): void;
}
