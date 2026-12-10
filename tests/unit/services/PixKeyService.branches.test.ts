/**
 * What it is: behaviour tests for the less common paths of PixKeyService (unknown ids, closed accounts,
 * random and phone keys, the key limit for businesses, and the demo recipient list).
 * Why it exists: the main rules are covered in PixService.test.ts; these cover the remaining branches.
 */
import { describe, expect, it } from 'vitest';
import { ConflictError, DomainError, NotFoundError } from '../../../src/domain/errors.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';
import { VALID_CNPJ } from '../../fixtures.ts';

/** Runs the action and returns the error it threw, so the test can check its code. */
function errorOf(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the action to throw');
}

describe('PixKeyService: lookups for unknown ids', () => {
  it('listing the keys of an unknown account is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() => services.pixKeys.listByAccount('conta-inexistente')).toThrow(NotFoundError);
  });

  it('listing returns only the keys of that account', () => {
    const { services, personAccount, merchantAccount } = createFakeWorld();
    services.pixKeys.register(personAccount.id, { keyType: 'EMAIL', keyValue: 'ana@example.com' });
    services.pixKeys.register(merchantAccount.id, { keyType: 'EMAIL', keyValue: 'loja@example.com' });

    const keys = services.pixKeys.listByAccount(personAccount.id);
    expect(keys.map((key) => key.keyValue)).toEqual(['ana@example.com']);
  });

  it('getting an unknown key is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() => services.pixKeys.getById('chave-inexistente')).toThrow(NotFoundError);
  });

  it('replacing an unknown key is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() =>
      services.pixKeys.replace('chave-inexistente', { keyType: 'EMAIL', keyValue: 'novo@example.com' }),
    ).toThrow(NotFoundError);
  });

  it('removing an unknown key is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() => services.pixKeys.remove('chave-inexistente')).toThrow(NotFoundError);
  });
});

describe('PixKeyService: account rules', () => {
  it('registering a key on an unknown account is a not-found error', () => {
    const { services } = createFakeWorld();
    expect(() =>
      services.pixKeys.register('conta-inexistente', { keyType: 'EMAIL', keyValue: 'x@example.com' }),
    ).toThrow(NotFoundError);
  });

  it('a closed account cannot register a key', () => {
    const { services, personAccount } = createFakeWorld();
    personAccount.close();

    const error = errorOf(() =>
      services.pixKeys.register(personAccount.id, { keyType: 'EMAIL', keyValue: 'ana@example.com' }),
    );
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code: 'ACCOUNT_CLOSED' });
  });

  it('a closed account does not list its keys to others as demo recipients', () => {
    const { services, personAccount, merchantAccount } = createFakeWorld();
    services.pixKeys.register(personAccount.id, { keyType: 'EMAIL', keyValue: 'ana@example.com' });
    services.pixKeys.register(merchantAccount.id, { keyType: 'EMAIL', keyValue: 'loja@example.com' });

    expect(services.pixKeys.listDemoRecipients(merchantAccount.id)).toEqual([
      { keyValue: 'ana@example.com', holderName: 'Ana' },
    ]);

    personAccount.close();

    expect(services.pixKeys.listDemoRecipients(merchantAccount.id)).toEqual([]);
  });
});

describe('PixKeyService: key value rules', () => {
  it('a CNPJ key is accepted for the business holder, even with punctuation', () => {
    const { services, merchantAccount } = createFakeWorld();
    const key = services.pixKeys.register(merchantAccount.id, { keyType: 'CNPJ', keyValue: VALID_CNPJ });
    expect(key.keyType).toBe('CNPJ');
    expect(key.keyValue).toBe('11222333000181');
  });

  it('a CNPJ key that is not the holder document is rejected', () => {
    const { services, personAccount } = createFakeWorld();
    const error = errorOf(() => services.pixKeys.register(personAccount.id, { keyType: 'CNPJ', keyValue: VALID_CNPJ }));
    expect(error).toMatchObject({ code: 'PIX_KEY_NOT_OWNED' });
  });

  it('a CPF key belonging to the holder is accepted', () => {
    const { services, person, personAccount } = createFakeWorld();
    const key = services.pixKeys.register(personAccount.id, { keyType: 'CPF', keyValue: person.document.value });
    expect(key.keyType).toBe('CPF');
    expect(key.keyValue).toBe(person.document.value);
  });

  it('a phone key is stored once, even when typed in another format', () => {
    const { services, personAccount } = createFakeWorld();
    services.pixKeys.register(personAccount.id, { keyType: 'PHONE', keyValue: '+55 (11) 98765-4321' });

    expect(() =>
      services.pixKeys.register(personAccount.id, { keyType: 'PHONE', keyValue: '+5511987654321' }),
    ).toThrow(ConflictError);
  });

  it('a random key is generated by the system, as a UUID, and each one is different', () => {
    const { services, personAccount } = createFakeWorld();
    const first = services.pixKeys.register(personAccount.id, { keyType: 'RANDOM' });
    const second = services.pixKeys.register(personAccount.id, { keyType: 'RANDOM' });

    expect(first.keyValue).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(second.keyValue).not.toBe(first.keyValue);
  });
});

describe('PixKeyService: business key limit', () => {
  it('a business can register up to 20 keys, and the 21st is rejected', () => {
    const { services, merchantAccount } = createFakeWorld();
    for (let index = 0; index < 20; index += 1) {
      services.pixKeys.register(merchantAccount.id, { keyType: 'RANDOM' });
    }

    const error = errorOf(() => services.pixKeys.register(merchantAccount.id, { keyType: 'RANDOM' }));
    expect(error).toMatchObject({ code: 'PIX_KEY_LIMIT' });
    expect(services.pixKeys.listByAccount(merchantAccount.id)).toHaveLength(20);
  });
});

describe('PixKeyService: removing keys and analytics', () => {
  it('removing a key deletes it and records pix_key_deleted without the key value', () => {
    const { services, personAccount, tracker } = createFakeWorld();
    const key = services.pixKeys.register(personAccount.id, { keyType: 'EMAIL', keyValue: 'ana@example.com' });

    services.pixKeys.remove(key.id);

    expect(services.pixKeys.listByAccount(personAccount.id)).toHaveLength(0);
    const deleted = tracker.events.filter((entry) => entry.event === 'pix_key_deleted');
    expect(deleted).toHaveLength(1);
    expect(JSON.stringify(deleted[0]?.properties)).not.toContain('ana@example.com');
  });
});
