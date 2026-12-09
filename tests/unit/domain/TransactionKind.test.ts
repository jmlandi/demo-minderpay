/**
 * What it is: tests of the income and expense kinds (`kind`) — default by technical type, consistency with direction
 *   and the kinds stored by Pix, charges and reversals.
 */
import { describe, expect, it } from 'vitest';
import { EXPENSE_KINDS, INCOME_KINDS, kindMatchesDirection, TRANSACTION_KINDS } from '../../../src/domain/enums.ts';
import { ValidationError } from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { createI18n } from '../../../src/i18n/index.ts';
import { transactionTitle } from '../../../src/i18n/transactions.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

describe('income and expense kinds', () => {
  it('income only with CREDIT, expenses only with DEBIT, reversal with both', () => {
    for (const kind of INCOME_KINDS) expect([kindMatchesDirection(kind, 'CREDIT'), kindMatchesDirection(kind, 'DEBIT')]).toEqual([true, false]);
    for (const kind of EXPENSE_KINDS) expect([kindMatchesDirection(kind, 'CREDIT'), kindMatchesDirection(kind, 'DEBIT')]).toEqual([false, true]);
    expect(kindMatchesDirection('REVERSAL', 'CREDIT') && kindMatchesDirection('REVERSAL', 'DEBIT')).toBe(true);
  });

  it('without `kind`, the technical type default applies; a kind inconsistent with the direction is rejected', () => {
    const { services, personAccount } = createFakeWorld();
    const deposit = services.ledger.deposit(personAccount.id, Money.fromCents(10_000), '', 'kind-dep-1');
    expect(deposit.kind).toBe('DEPOSIT');
    expect(() =>
      services.ledger.record({
        accountId: personAccount.id,
        type: 'PIX_IN',
        kind: 'RENT',
        direction: 'CREDIT',
        amount: Money.fromCents(100),
        category: 'OTHER',
        description: '',
      }),
    ).toThrow(ValidationError);
  });

  it('a paid and refunded charge stores sale, fee, fee refund and customer refund — with the charge description', () => {
    const { services, merchantAccount, repositories } = createFakeWorld();
    const charge = services.charges.create(merchantAccount.id, { amountCents: 10_000, method: 'CREDIT', installments: 3, description: 'Mesa' });
    services.charges.pay(charge.id, 'kind-pay-1');
    services.charges.refund(charge.id, 'kind-refund-1');
    const entries = repositories.transactions.items.filter((item) => item.accountId === merchantAccount.id);
    expect(entries.map((item) => [item.kind, item.description])).toEqual([
      ['SALE', 'Mesa'],
      ['SALE_FEE', 'Mesa'],
      ['FEE_REFUND', 'Mesa'],
      ['CUSTOMER_REFUND', 'Mesa'],
    ]);
  });

  it("reversal is REVERSAL and keeps the original's detail", () => {
    const { services, personAccount } = createFakeWorld();
    const deposit = services.ledger.deposit(personAccount.id, Money.fromCents(10_000), 'Mesada', 'kind-dep-2');
    const reversal = services.ledger.reverse(deposit.id, 'kind-rev-1');
    expect([reversal.kind, reversal.description]).toEqual(['REVERSAL', 'Mesada']);
  });

  it('the title comes out translated: name of who paid/received or the kind with the detail', () => {
    const { t: pt } = createI18n('pt-BR');
    const { t: en } = createI18n('en');
    expect(transactionTitle(pt, { kind: 'SALE', description: 'Bolo de fubá', counterpartyName: null })).toBe('Venda: Bolo de fubá');
    expect(transactionTitle(en, { kind: 'SALE', description: 'Bolo de fubá', counterpartyName: null })).toBe('Sale: Bolo de fubá');
    expect(transactionTitle(en, { kind: 'CAPITAL_CONTRIBUTION', description: '', counterpartyName: null })).toBe('Capital contribution');
    expect(transactionTitle(en, { kind: 'SALARY', description: '', counterpartyName: 'Nuvem Tecnologia' })).toBe('Nuvem Tecnologia');
    for (const kind of TRANSACTION_KINDS) expect(en.labels.transactionKinds[kind]).toBeTruthy();
  });
});
