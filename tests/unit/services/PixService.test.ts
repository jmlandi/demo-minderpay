/**
 * What it is: tests of PixService and PixKeyService.
 */
import { describe, expect, it } from 'vitest';
import { BusinessRuleError, ConflictError, InsufficientFundsError } from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';
import { VALID_CPF } from '../../fixtures.ts';

function fundedWorld() {
  const world = createFakeWorld();
  world.services.ledger.deposit(world.personAccount.id, Money.fromCents(10_000), 'Depósito', 'seed-deposit');
  world.services.pixKeys.register(world.merchantAccount.id, { keyType: 'EMAIL', keyValue: 'loja@example.com' });
  return world;
}

describe('PixService', () => {
  it('Pix to an internal key debits the source and credits the destination', () => {
    const { services, personAccount, merchantAccount, repositories } = fundedWorld();
    const sent = services.pix.transfer({
      fromAccountId: personAccount.id,
      pixKey: 'LOJA@example.com',
      amount: Money.fromCents(2500),
      description: 'Almoço',
      idempotencyKey: 'pix-key-0001',
    });
    expect(sent).toMatchObject({ type: 'PIX_OUT', counterpartyName: 'Loja' });
    expect(personAccount.balance.cents).toBe(7500);
    expect(merchantAccount.balance.cents).toBe(2500);
    const received = repositories.transactions.findRelated(sent.id, 'PIX_IN');
    expect(received?.counterpartyName).toBe('Ana');
  });

  it("idempotency: repeating the Pix with the same key doesn't debit twice", () => {
    const { services, personAccount, merchantAccount } = fundedWorld();
    const input = {
      fromAccountId: personAccount.id,
      pixKey: 'loja@example.com',
      amount: Money.fromCents(2500),
      description: 'Almoço',
      idempotencyKey: 'pix-key-0001',
    };
    const first = services.pix.transfer(input);
    const second = services.pix.transfer(input);
    expect(second.id).toBe(first.id);
    expect(personAccount.balance.cents).toBe(7500);
    expect(merchantAccount.balance.cents).toBe(2500);
  });

  it('Pix to an external key only debits the source', () => {
    const { services, personAccount } = fundedWorld();
    const sent = services.pix.transfer({
      fromAccountId: personAccount.id,
      pixKey: 'alguem@outrobanco.com',
      amount: Money.fromCents(1000),
      description: 'Presente',
      idempotencyKey: 'pix-key-0002',
    });
    expect(sent.counterpartyName).toBeNull(); // the screen shows "Destinatário em outra instituição" translated
    expect(sent.kind).toBe('PIX_SENT');
    expect(personAccount.balance.cents).toBe(9000);
  });

  it('insufficient balance on Pix', () => {
    const { services, personAccount } = fundedWorld();
    expect(() =>
      services.pix.transfer({
        fromAccountId: personAccount.id,
        pixKey: 'loja@example.com',
        amount: Money.fromCents(10_001),
        description: 'Caro demais',
        idempotencyKey: 'pix-key-0003',
      }),
    ).toThrow(InsufficientFundsError);
  });

  it("doesn't allow Pix to the account itself", () => {
    const { services, personAccount } = fundedWorld();
    services.pixKeys.register(personAccount.id, { keyType: 'EMAIL', keyValue: 'ana@example.com' });
    expect(() =>
      services.pix.transfer({
        fromAccountId: personAccount.id,
        pixKey: 'ana@example.com',
        amount: Money.fromCents(100),
        description: 'Eu mesma',
        idempotencyKey: 'pix-key-0004',
      }),
    ).toThrow(BusinessRuleError);
  });

  it('fires pix_sent and pix_received without personal data', () => {
    const { services, personAccount, merchantAccount, tracker } = fundedWorld();
    tracker.events.length = 0; // ignores the setup's pix_key_created
    const sent = services.pix.transfer({
      fromAccountId: personAccount.id,
      pixKey: 'loja@example.com',
      amount: Money.fromCents(500),
      description: 'Café',
      idempotencyKey: 'pix-key-0005',
    });
    expect(tracker.events).toEqual([
      {
        event: 'pix_sent',
        properties: { accountId: personAccount.id, transactionId: sent.id, amountCents: 500, isInternal: true },
      },
      { event: 'pix_received', properties: { accountId: merchantAccount.id, amountCents: 500 } },
    ]);
  });

  it("reversing an internal Pix returns the money and reverses the recipient's credit", () => {
    const { services, personAccount, merchantAccount } = fundedWorld();
    const sent = services.pix.transfer({
      fromAccountId: personAccount.id,
      pixKey: 'loja@example.com',
      amount: Money.fromCents(2500),
      description: 'Almoço',
      idempotencyKey: 'pix-key-0006',
    });
    services.ledger.reverse(sent.id, 'reversal-key-1');
    expect(personAccount.balance.cents).toBe(10_000);
    expect(merchantAccount.balance.cents).toBe(0);
  });
});

describe('PixKeyService', () => {
  it('a CPF key must belong to the holder', () => {
    const { services, personAccount } = createFakeWorld();
    expect(() => services.pixKeys.register(personAccount.id, { keyType: 'CPF', keyValue: VALID_CPF })).toThrow(
      BusinessRuleError,
    );
  });

  it('a key is unique in the system', () => {
    const { services, personAccount, merchantAccount } = createFakeWorld();
    services.pixKeys.register(personAccount.id, { keyType: 'EMAIL', keyValue: 'x@example.com' });
    expect(() =>
      services.pixKeys.register(merchantAccount.id, { keyType: 'EMAIL', keyValue: 'X@example.com' }),
    ).toThrow(ConflictError);
  });

  it('an individual has at most 5 keys', () => {
    const { services, personAccount } = createFakeWorld();
    for (let index = 0; index < 5; index += 1) {
      services.pixKeys.register(personAccount.id, { keyType: 'RANDOM' });
    }
    expect(() => services.pixKeys.register(personAccount.id, { keyType: 'RANDOM' })).toThrow(BusinessRuleError);
  });
});

describe('PixKeyService: replace, delete and testing shortcut', () => {
  it('replaces the email key (deletes the old one, creates the new one)', () => {
    const { services, personAccount, repositories } = createFakeWorld();
    const original = services.pixKeys.register(personAccount.id, { keyType: 'EMAIL', keyValue: 'velho@example.com' });
    const replaced = services.pixKeys.replace(original.id, { keyType: 'EMAIL', keyValue: 'NOVO@example.com' });
    expect(replaced.keyValue).toBe('novo@example.com');
    expect(repositories.pixKeys.findById(original.id)).toBeNull();
    expect(services.pixKeys.listByAccount(personAccount.id)).toHaveLength(1);
  });

  it("key events don't carry the key value (it may be an email)", () => {
    const { services, personAccount, tracker } = createFakeWorld();
    const key = services.pixKeys.register(personAccount.id, { keyType: 'EMAIL', keyValue: 'ana@example.com' });
    services.pixKeys.remove(key.id);
    expect(tracker.events).toEqual([
      { event: 'pix_key_created', properties: { accountId: personAccount.id, keyType: 'EMAIL' } },
      { event: 'pix_key_deleted', properties: { accountId: personAccount.id, keyType: 'EMAIL' } },
    ]);
    expect(JSON.stringify(tracker.events)).not.toContain('ana@example.com');
  });

  it("the testing shortcut lists only the OTHER accounts' email keys, with the holder", () => {
    const { services, personAccount, merchantAccount } = createFakeWorld();
    services.pixKeys.register(personAccount.id, { keyType: 'EMAIL', keyValue: 'ana@example.com' });
    services.pixKeys.register(merchantAccount.id, { keyType: 'EMAIL', keyValue: 'loja@example.com' });
    services.pixKeys.register(merchantAccount.id, { keyType: 'RANDOM' });
    expect(services.pixKeys.listDemoRecipients(personAccount.id)).toEqual([
      { keyValue: 'loja@example.com', holderName: 'Loja' },
    ]);
  });
});
