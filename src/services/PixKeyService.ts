/**
 * What it is: rules for registering, replacing and removing Pix keys.
 * Why it exists: holds the Central Bank rules, simplified for the demo
 *   (key unique in the system, CPF/CNPJ only the holder's own, key limit per account).
 *   A key isn't edited: "replace" = delete the old one and create the new one, in one atomic operation.
 * Used by: Pix key controllers (API and screen).
 */
import type { IAnalyticsTracker } from '../analytics/IAnalyticsTracker.ts';
import { PixKey } from '../domain/entities/PixKey.ts';
import type { CustomerType, PixKeyType } from '../domain/enums.ts';
import { BusinessRuleError, ConflictError, NotFoundError } from '../domain/errors.ts';
import { PixKeyValue } from '../domain/value-objects/PixKeyValue.ts';
import type { IAccountRepository } from '../repositories/interfaces/IAccountRepository.ts';
import type { ICustomerRepository } from '../repositories/interfaces/ICustomerRepository.ts';
import type { IPixKeyRepository } from '../repositories/interfaces/IPixKeyRepository.ts';
import type { IUnitOfWork } from '../repositories/interfaces/IUnitOfWork.ts';

/** Key limits per account set by the Central Bank (PF: 5, PJ: 20). */
const MAX_KEYS_BY_CUSTOMER_TYPE: Record<CustomerType, number> = { PF: 5, PJ: 20 };

export interface RegisterPixKeyInput {
  keyType: PixKeyType;
  /** Not used for a random key (RANDOM), which the system generates. */
  keyValue?: string;
}

/** A key from another demo account, with the holder's name (testing shortcut on the Pix screen). */
export interface DemoRecipient {
  keyValue: string;
  holderName: string;
}

export class PixKeyService {
  constructor(
    private readonly pixKeys: IPixKeyRepository,
    private readonly accounts: IAccountRepository,
    private readonly customers: ICustomerRepository,
    private readonly unitOfWork: IUnitOfWork,
    private readonly analytics: IAnalyticsTracker,
  ) {}

  /** Keys registered on an account. */
  listByAccount(accountId: string): PixKey[] {
    if (!this.accounts.findById(accountId)) throw new NotFoundError('Conta', accountId);
    return this.pixKeys.listByAccount(accountId);
  }

  /** Finds a key or throws NotFoundError. */
  getById(id: string): PixKey {
    const key = this.pixKeys.findById(id);
    if (!key) throw new NotFoundError('Chave Pix', id);
    return key;
  }

  /** Registers a key for the account, applying the uniqueness and ownership rules. */
  register(accountId: string, input: RegisterPixKeyInput): PixKey {
    const key = this.create(accountId, input);
    this.trackKey('pix_key_created', key);
    return key;
  }

  /**
   * Replaces one key with another the way banking apps do: deletes the old one and creates the new one.
   * Both happen together — if the new one is invalid or already exists, the old one stays.
   */
  replace(id: string, input: RegisterPixKeyInput): PixKey {
    const current = this.getById(id);
    const created = this.unitOfWork.run(() => {
      this.pixKeys.delete(current.id);
      return this.create(current.accountId, input);
    });
    // Only after both were stored: a rolled-back replacement records nothing.
    this.trackKey('pix_key_deleted', current);
    this.trackKey('pix_key_created', created);
    return created;
  }

  /** Removes a key (to "replace" a key, use `replace`). */
  remove(id: string): void {
    const key = this.getById(id);
    this.pixKeys.delete(id);
    this.trackKey('pix_key_deleted', key);
  }

  /** Checks the rules and stores the key, without recording an event. */
  private create(accountId: string, input: RegisterPixKeyInput): PixKey {
    const account = this.accounts.findById(accountId);
    if (!account) throw new NotFoundError('Conta', accountId);
    if (!account.isOpen()) throw new BusinessRuleError('ACCOUNT_CLOSED', 'Esta conta está encerrada.');
    const customer = this.customers.findById(account.customerId);
    if (!customer) throw new NotFoundError('Cliente', account.customerId);

    const value = PixKeyValue.create(input.keyType, input.keyValue);
    const isDocumentKey = value.type === 'CPF' || value.type === 'CNPJ';
    if (isDocumentKey && value.value !== customer.document.value) {
      throw new BusinessRuleError('PIX_KEY_NOT_OWNED', 'A chave CPF/CNPJ precisa ser o documento do titular.');
    }
    if (this.pixKeys.findByValue(value.value)) {
      throw new ConflictError('PIX_KEY_ALREADY_EXISTS', 'Esta chave Pix já está cadastrada.');
    }
    const maxKeys = MAX_KEYS_BY_CUSTOMER_TYPE[customer.type];
    if (this.pixKeys.listByAccount(accountId).length >= maxKeys) {
      throw new BusinessRuleError('PIX_KEY_LIMIT', `Limite de ${maxKeys} chaves por conta atingido.`);
    }

    const key = PixKey.register(accountId, value);
    this.pixKeys.insert(key);
    return key;
  }

  /** Without the key value (it may be an email or document): only the type. */
  private trackKey(event: 'pix_key_created' | 'pix_key_deleted', key: PixKey): void {
    this.analytics.track(event, { accountId: key.accountId, keyType: key.keyType });
  }

  /**
   * Email keys of the OTHER open demo accounts, with the holder's name.
   * It only exists to make transfer testing easier on screen (a real bank wouldn't expose this).
   */
  listDemoRecipients(exceptAccountId: string): DemoRecipient[] {
    return this.pixKeys
      .listByType('EMAIL')
      .filter((key) => key.accountId !== exceptAccountId)
      .flatMap((key) => {
        const account = this.accounts.findById(key.accountId);
        const holder = account?.isOpen() ? this.customers.findById(account.customerId) : null;
        return holder ? [{ keyValue: key.keyValue, holderName: holder.name }] : [];
      });
  }
}
