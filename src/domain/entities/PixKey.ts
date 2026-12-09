/**
 * What it is: Pix Key entity — the "alias" (CPF, email, phone...) that points to an account.
 * Why it exists: whoever sends a Pix only needs the key, not the branch and account.
 *   Demo rule: a key isn't edited; you delete it and create another (like banking apps).
 * Used by: PixKeyService and PixService.
 */
import { randomUUID } from 'node:crypto';
import type { PixKeyType } from '../enums.ts';
import type { PixKeyValue } from '../value-objects/PixKeyValue.ts';

export interface PixKeyProps {
  id: string;
  accountId: string;
  keyType: PixKeyType;
  keyValue: string;
  createdAt: string;
  updatedAt: string;
}

export class PixKey {
  private constructor(private readonly props: PixKeyProps) {}

  /** Registers a new key for the account. */
  static register(accountId: string, value: PixKeyValue): PixKey {
    const now = new Date().toISOString();
    return new PixKey({
      id: randomUUID(),
      accountId,
      keyType: value.type,
      keyValue: value.value,
      createdAt: now,
      updatedAt: now,
    });
  }

  /** Rebuilds a key read from the database. */
  static restore(props: PixKeyProps): PixKey {
    return new PixKey(props);
  }

  get id(): string {
    return this.props.id;
  }
  get accountId(): string {
    return this.props.accountId;
  }
  get keyType(): PixKeyType {
    return this.props.keyType;
  }
  get keyValue(): string {
    return this.props.keyValue;
  }
  get createdAt(): string {
    return this.props.createdAt;
  }
  get updatedAt(): string {
    return this.props.updatedAt;
  }

  toJSON(): PixKeyProps {
    return { ...this.props };
  }
}
