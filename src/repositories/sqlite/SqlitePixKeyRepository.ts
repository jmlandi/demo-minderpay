/**
 * What it is: Pix key repository in SQLite.
 * Why it exists: isolates the SQL; the rest of the app doesn't know the database is SQLite.
 * Used by: PixKeyService and PixService (via IPixKeyRepository).
 */
import type { DatabaseConnection } from '../../database/connection.ts';
import { PixKey } from '../../domain/entities/PixKey.ts';
import type { PixKeyType } from '../../domain/enums.ts';
import type { IPixKeyRepository } from '../interfaces/IPixKeyRepository.ts';

interface PixKeyRow {
  id: string;
  account_id: string;
  key_type: PixKeyType;
  key_value: string;
  created_at: string;
  updated_at: string;
}

export class SqlitePixKeyRepository implements IPixKeyRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Finds a key by id. */
  findById(id: string): PixKey | null {
    const row = this.db.prepare('SELECT * FROM pix_keys WHERE id = ?').get(id) as PixKeyRow | undefined;
    return row ? toEntity(row) : null;
  }

  /** Finds by the already-normalized value — that's how the destination account of a Pix is found. */
  findByValue(value: string): PixKey | null {
    const row = this.db.prepare('SELECT * FROM pix_keys WHERE key_value = ?').get(value) as PixKeyRow | undefined;
    return row ? toEntity(row) : null;
  }

  /** Keys of an account, in the order they were created. */
  listByAccount(accountId: string): PixKey[] {
    const rows = this.db
      .prepare('SELECT * FROM pix_keys WHERE account_id = ? ORDER BY created_at ASC')
      .all(accountId) as PixKeyRow[];
    return rows.map(toEntity);
  }

  /** All keys of a type, in the order they were created. */
  listByType(keyType: PixKeyType): PixKey[] {
    const rows = this.db
      .prepare('SELECT * FROM pix_keys WHERE key_type = ? ORDER BY created_at ASC')
      .all(keyType) as PixKeyRow[];
    return rows.map(toEntity);
  }

  /** Stores a new key. */
  insert(key: PixKey): void {
    this.db
      .prepare(
        `INSERT INTO pix_keys (id, account_id, key_type, key_value, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(key.id, key.accountId, key.keyType, key.keyValue, key.createdAt, key.updatedAt);
  }

  /** Removes the key. */
  delete(id: string): void {
    this.db.prepare('DELETE FROM pix_keys WHERE id = ?').run(id);
  }
}

function toEntity(row: PixKeyRow): PixKey {
  return PixKey.restore({
    id: row.id,
    accountId: row.account_id,
    keyType: row.key_type,
    keyValue: row.key_value,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}
