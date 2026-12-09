/**
 * What it is: in-memory Pix key repository, for tests.
 * Used by: service unit tests.
 */
import type { PixKey } from '../../src/domain/entities/PixKey.ts';
import type { PixKeyType } from '../../src/domain/enums.ts';
import type { IPixKeyRepository } from '../../src/repositories/interfaces/IPixKeyRepository.ts';

export class InMemoryPixKeyRepository implements IPixKeyRepository {
  readonly items = new Map<string, PixKey>();

  findById(id: string): PixKey | null {
    return this.items.get(id) ?? null;
  }

  findByValue(value: string): PixKey | null {
    return [...this.items.values()].find((key) => key.keyValue === value) ?? null;
  }

  listByAccount(accountId: string): PixKey[] {
    return [...this.items.values()].filter((key) => key.accountId === accountId);
  }

  listByType(keyType: PixKeyType): PixKey[] {
    return [...this.items.values()].filter((key) => key.keyType === keyType);
  }

  insert(key: PixKey): void {
    this.items.set(key.id, key);
  }

  delete(id: string): void {
    this.items.delete(id);
  }
}
