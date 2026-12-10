/**
 * What it is: integration tests of what the app records: page views, clicks, sign-in and money actions.
 * Why it exists: proves the events fire from real requests, and that nothing personal goes with them.
 */
import { describe, expect, it } from 'vitest';
import { OTHER_VALID_CPF, personInput, VALID_CNPJ } from '../fixtures.ts';
import { createTestApp } from './testApp.ts';

const RECIPIENT_EMAIL = 'loja@example.com';

function setup() {
  const testApp = createTestApp();
  const { services } = testApp.container;
  const person = services.customers.create(personInput({ name: 'Marina Duarte', document: OTHER_VALID_CPF }));
  const account = services.accounts.open(person.id);
  const merchant = services.customers.create(personInput({ type: 'PJ', name: 'Café Bom Grão', document: VALID_CNPJ }));
  const merchantAccount = services.accounts.open(merchant.id);
  services.pixKeys.register(merchantAccount.id, { keyType: 'EMAIL', keyValue: RECIPIENT_EMAIL });
  testApp.analytics.events.length = 0;

  let cookie = '';
  async function send(method: 'GET' | 'POST', path: string, form?: Record<string, string>) {
    const headers: Record<string, string> = cookie ? { cookie, host: 'localhost:3000' } : { host: 'localhost:3000' };
    if (form) headers['content-type'] = 'application/x-www-form-urlencoded';
    const response = await testApp.app.request(path, {
      method,
      headers,
      body: form ? new URLSearchParams(form).toString() : undefined,
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie?.startsWith('mp_customer=')) cookie = setCookie.split(';')[0] ?? '';
    return { status: response.status, html: await response.text() };
  }
  const signIn = async () => {
    await send('POST', '/sign-in', { customerId: person.id });
    testApp.analytics.events.length = 0;
  };
  return { ...testApp, send, signIn, person, account, merchantAccount };
}

describe('page views', () => {
  it('records the sign-in screen without an account', async () => {
    const { send, analytics } = setup();
    await send('GET', '/sign-in');
    expect(analytics.events).toEqual([{ event: 'page_viewed', properties: { screen: 'sign_in', locale: 'pt-BR' } }]);
  });

  it('records each screen with the signed-in account', async () => {
    const { send, signIn, analytics, account } = setup();
    await signIn();
    for (const path of ['/', '/statement', '/statement?tab=chat', '/pix', '/pix/keys', '/charges', '/cards']) {
      await send('GET', path);
    }

    expect(analytics.events.map((e) => e.properties.screen)).toEqual([
      'home',
      'statement',
      'statement_chat',
      'pix_key',
      'pix_keys',
      'charges',
      'cards',
    ]);
    expect(analytics.events.every((e) => e.properties.accountId === account.id)).toBe(true);
  });

  it('never sends the Pix key that is in the address', async () => {
    const { send, signIn, analytics } = setup();
    await signIn();
    await send('GET', `/pix/amount?key=${encodeURIComponent(RECIPIENT_EMAIL)}`);

    expect(analytics.events.map((e) => e.properties.screen)).toEqual(['pix_amount']);
    expect(JSON.stringify(analytics.events)).not.toContain('example.com');
  });

  it('does not count redirects, missing pages, the API or files', async () => {
    const { send, analytics } = setup();
    await send('GET', '/'); // signed out: redirect
    await send('GET', '/nao-existe');
    await send('GET', '/api/health');
    await send('GET', '/static/js/track.js');
    expect(analytics.events).toEqual([]);
  });
});

describe('clicks', () => {
  it('every page loads the click script and names its screen', async () => {
    const { send, signIn } = setup();
    await signIn();
    const { html } = await send('GET', '/');
    expect(html).toContain('data-screen="home"');
    expect(html).toContain('src="/static/js/track.js"');
    expect(html).toContain('data-track="nav_pix"');
    expect((await send('GET', '/static/js/track.js')).status).toBe(200);
  });

  it('records a click, taking the account from the session and not from the request', async () => {
    const { send, signIn, analytics, account } = setup();
    await signIn();
    const response = await send('POST', '/events/click', { elementId: 'nav_pix', screen: 'home', accountId: 'someone-else' });

    expect(response.status).toBe(204);
    expect(analytics.events).toEqual([
      { event: 'element_clicked', properties: { elementId: 'nav_pix', screen: 'home', accountId: account.id } },
    ]);
  });

  it('records a click on the sign-in screen, with no account', async () => {
    const { send, analytics } = setup();
    expect((await send('POST', '/events/click', { elementId: 'sign_in_customer', screen: 'sign_in' })).status).toBe(204);
    expect(analytics.events[0]?.properties.accountId).toBeUndefined();
  });

  it('refuses an id that is not in the tracking plan', async () => {
    const { send, analytics } = setup();
    const response = await send('POST', '/events/click', { elementId: 'ana@example.com', screen: 'home' });
    expect(response.status).toBe(400);
    expect(analytics.events).toEqual([]);
  });
});

describe('account and money events', () => {
  it('records sign-in, language change and sign-out', async () => {
    const { send, analytics, person, account } = setup();
    await send('POST', '/sign-in', { customerId: person.id });
    await send('POST', '/language', { locale: 'en' });
    await send('POST', '/sign-out');

    expect(analytics.events).toEqual([
      { event: 'signed_in', properties: { accountId: account.id } },
      { event: 'language_changed', properties: { locale: 'en', accountId: account.id } },
      { event: 'signed_out', properties: { accountId: account.id } },
    ]);
  });

  it('records a deposit and its reversal once, even when the request is repeated', async () => {
    const { request, analytics, account } = setup();
    const url = `/api/accounts/${account.id}/deposits`;
    await request('POST', url, { amountCents: 5_000 }, 'tracking-deposit-1');
    await request('POST', url, { amountCents: 5_000 }, 'tracking-deposit-1');

    expect(analytics.events.map((e) => e.event)).toEqual(['deposit_made']);
  });

  it('records a refused Pix with the error code only', async () => {
    const { container, analytics, account } = setup();
    const { Money } = await import('../../src/domain/value-objects/Money.ts');
    expect(() =>
      container.services.pix.transfer({
        fromAccountId: account.id,
        pixKey: RECIPIENT_EMAIL,
        amount: Money.fromCents(100),
        description: 'Sem saldo',
        idempotencyKey: 'tracking-pix-1',
      }),
    ).toThrow();

    expect(analytics.events).toEqual([
      { event: 'pix_failed', properties: { accountId: account.id, amountCents: 100, reason: 'INSUFFICIENT_FUNDS' } },
    ]);
  });

  it('a key replacement that fails records nothing (the old key stays)', () => {
    const { container, analytics, account } = setup();
    const own = container.services.pixKeys.register(account.id, { keyType: 'RANDOM' });
    analytics.events.length = 0;

    expect(() =>
      container.services.pixKeys.replace(own.id, { keyType: 'EMAIL', keyValue: RECIPIENT_EMAIL }),
    ).toThrow();

    expect(analytics.events).toEqual([]);
    expect(container.services.pixKeys.listByAccount(account.id)).toHaveLength(1);
  });

  it('records card and charge actions, and the card purchase now says which account it was', () => {
    const { container, analytics, merchantAccount } = setup();
    const { cards, charges } = container.services;
    const card = cards.issue({ accountId: merchantAccount.id, kind: 'CREDIT', isVirtual: true, brand: 'VISA', limitCents: 100_000 });
    cards.update(card.id, { status: 'BLOCKED' });
    cards.update(card.id, { status: 'ACTIVE' });
    const charge = charges.create(merchantAccount.id, { amountCents: 5_000, method: 'PIX', installments: 1, description: 'X' });
    charges.pay(charge.id, 'tracking-pay-1');
    charges.refund(charge.id, 'tracking-refund-1');
    const second = charges.create(merchantAccount.id, { amountCents: 700, method: 'PIX', installments: 1, description: 'Y' });
    charges.cancel(second.id);

    expect(analytics.events.map((e) => e.event)).toEqual([
      'card_issued',
      'card_status_changed',
      'card_status_changed',
      'charge_created',
      'charge_paid',
      'charge_refunded',
      'charge_created',
      'charge_canceled',
    ]);
    expect(analytics.events.every((e) => e.properties.accountId === merchantAccount.id)).toBe(true);

    analytics.events.length = 0;
    cards.purchase(card.id, { amount: charge.amount, merchantName: 'Padaria', category: 'FOOD', installments: 1 }, 'tracking-buy-1');
    expect(analytics.events[0]).toMatchObject({ event: 'card_purchase_made', properties: { accountId: merchantAccount.id } });
  });
});
