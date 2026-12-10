/**
 * What it is: integration tests of a few web screens' edge cases: blocking and unblocking a card,
 * a charge quote with a wrong amount, and creating a charge without a description.
 * Why it exists: the main flows are covered by cards.test.ts, charges.test.ts and web.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { Money } from '../../src/domain/value-objects/Money.ts';
import { OTHER_VALID_CPF, personInput, VALID_CNPJ } from '../fixtures.ts';
import { createTestApp } from './testApp.ts';

function createBrowser(app: ReturnType<typeof createTestApp>['app']) {
  let cookie = '';
  async function send(method: 'GET' | 'POST', path: string, form?: Record<string, string>) {
    const headers: Record<string, string> = cookie ? { cookie, host: "localhost:3000" } : { host: "localhost:3000" };
    if (form) headers['content-type'] = 'application/x-www-form-urlencoded';
    const response = await app.request(path, { method, headers, body: form ? new URLSearchParams(form) : undefined });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0] ?? '';
    return { status: response.status, location: response.headers.get('location'), html: await response.text() };
  }
  return { get: (path: string) => send('GET', path), post: (path: string, form: Record<string, string> = {}) => send('POST', path, form) };
}

async function signedInAs(customerKind: 'person' | 'merchant') {
  const testApp = createTestApp();
  const { services } = testApp.container;
  const person = services.customers.create(personInput({ name: 'Marina Duarte', document: OTHER_VALID_CPF }));
  const personAccount = services.accounts.open(person.id);
  const merchant = services.customers.create(personInput({ type: 'PJ', name: 'Café Bom Grão', document: VALID_CNPJ }));
  const merchantAccount = services.accounts.open(merchant.id);
  const browser = createBrowser(testApp.app);
  const customerId = customerKind === 'person' ? person.id : merchant.id;
  await browser.post('/entrar', { customerId });
  return { ...testApp, browser, personAccount, merchantAccount };
}

describe('Cards screen: blocking and unblocking', () => {
  it('blocking a card goes back to the list with the "blocked" notice', async () => {
    const { browser, container, personAccount } = await signedInAs('person');
    const card = container.services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: true, brand: 'VISA' });

    expect(await browser.post(`/cartoes/${card.id}/bloquear`)).toMatchObject({
      status: 302,
      location: '/cartoes?ok=bloqueado',
    });
    expect(container.services.cards.getById(card.id).status).toBe('BLOCKED');
  });

  it('unblocking a card goes back to the list with the "unblocked" notice', async () => {
    const { browser, container, personAccount } = await signedInAs('person');
    const card = container.services.cards.issue({ accountId: personAccount.id, kind: 'DEBIT', isVirtual: true, brand: 'VISA' });
    container.services.cards.update(card.id, { status: 'BLOCKED' });

    expect(await browser.post(`/cartoes/${card.id}/desbloquear`)).toMatchObject({
      status: 302,
      location: '/cartoes?ok=desbloqueado',
    });
    expect(container.services.cards.getById(card.id).status).toBe('ACTIVE');
  });
});

describe('Charges screen: quote and creation edge cases', () => {
  it('a quote with an invalid amount shows the error with a 400', async () => {
    const { browser } = await signedInAs('merchant');
    const response = await browser.get('/cobrar?valor=-5&metodo=PIX&parcelas=1');
    expect(response.status).toBe(400);
  });

  it('creating a charge without a description uses the default description', async () => {
    const { browser, container, merchantAccount } = await signedInAs('merchant');

    const created = await browser.post('/cobrar', { centavos: '5000', metodo: 'PIX', parcelas: '1' });

    expect(created).toMatchObject({ status: 302, location: '/cobrar?ok=criada' });
    const [charge] = container.services.charges.list({ accountId: merchantAccount.id }, { page: 1, limit: 5 }).items;
    expect(charge?.toJSON().amountCents).toBe(5000);
    expect(charge?.toJSON().description).toEqual(expect.any(String));
    expect(charge?.toJSON().description?.length).toBeGreaterThan(0);
  });
});

describe('Statement screen: entries of the same day', () => {
  it('two entries made on the same day are both shown in the statement', async () => {
    const { browser, container, personAccount } = await signedInAs('person');
    container.services.ledger.deposit(personAccount.id, Money.fromCents(1000), 'Depósito matinal', 'deposito-dia-1');
    container.services.ledger.deposit(personAccount.id, Money.fromCents(2000), 'Depósito vespertino', 'deposito-dia-2');

    const response = await browser.get('/extrato');
    expect(response.status).toBe(200);
    expect(response.html).toContain('Depósito matinal');
    expect(response.html).toContain('Depósito vespertino');
  });
});
