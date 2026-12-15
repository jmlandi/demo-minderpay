/**
 * What it is: integration tests of the screen language — PT | EN button, cookie, pages, forms,
 *   errors and agents in English, and the API staying in Portuguese.
 */
import { describe, expect, it } from 'vitest';
import { OTHER_VALID_CPF, personInput, VALID_CNPJ } from '../fixtures.ts';
import { createTestApp } from './testApp.ts';

/** Minimal browser that keeps ALL cookies (session and language) and doesn't follow redirects. */
function createBrowser(app: ReturnType<typeof createTestApp>['app']) {
  const cookies = new Map<string, string>();
  async function send(method: 'GET' | 'POST', path: string, form?: Record<string, string>) {
    const headers: Record<string, string> = { host: 'localhost:3000' };
    if (cookies.size > 0) headers.cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    if (form) headers['content-type'] = 'application/x-www-form-urlencoded';
    const response = await app.request(path, { method, headers, body: form ? new URLSearchParams(form) : undefined });
    for (const header of response.headers.getSetCookie()) {
      const [pair = ''] = header.split(';');
      const [name = '', value = ''] = pair.split('=');
      cookies.set(name, value);
    }
    return { status: response.status, location: response.headers.get('location'), html: await response.text() };
  }
  return {
    cookies,
    get: (path: string) => send('GET', path),
    post: (path: string, form: Record<string, string> = {}) => send('POST', path, form),
  };
}

function setup() {
  const testApp = createTestApp();
  const { services } = testApp.container;
  const person = services.customers.create(personInput({ name: 'Marina Duarte', document: OTHER_VALID_CPF }));
  const personAccount = services.accounts.open(person.id);
  const merchant = services.customers.create(personInput({ type: 'PJ', name: 'Café Bom Grão', document: VALID_CNPJ }));
  services.accounts.open(merchant.id);
  services.pixKeys.register(personAccount.id, { keyType: 'EMAIL', keyValue: 'marina@example.com' });
  return { ...testApp, browser: createBrowser(testApp.app), person, personAccount };
}

/** Signs in as Marina and switches to English. */
async function signedInEnglish(world: ReturnType<typeof setup>) {
  await world.browser.post('/sign-in', { customerId: world.person.id });
  const switched = await world.browser.post('/language', { locale: 'en', back: '/' });
  expect(switched).toMatchObject({ status: 302, location: '/' });
}

function hiddenValue(html: string, name: string): string {
  const match = new RegExp(`name="${name}" value="([^"]*)"`).exec(html);
  if (!match?.[1]) throw new Error(`campo ${name} não encontrado`);
  return match[1];
}

describe('language switch', () => {
  it('the header has PT | EN (also on the sign-in screen) and goes back to the same screen', async () => {
    const world = setup();
    const login = await world.browser.get('/sign-in');
    expect(login.html).toContain('<html lang="pt-BR">');
    expect(login.html).toContain('action="/language"');
    expect(login.html).toContain('name="back" value="/sign-in"');

    const switched = await world.browser.post('/language', { locale: 'en', back: '/sign-in' });
    expect(switched).toMatchObject({ status: 302, location: '/sign-in' });
    expect(world.browser.cookies.get('mp_locale')).toBe('en');

    const english = await world.browser.get('/sign-in');
    expect(english.html).toContain('<html lang="en">');
    expect(english.html).toContain('Sign in as…');
    expect(english.html).toContain('aria-pressed="true"');
  });

  it("doesn't redirect outside the app and rejects an unknown language", async () => {
    const world = setup();
    expect((await world.browser.post('/language', { locale: 'en', back: '//evil.example' })).location).toBe('/');
    expect((await world.browser.post('/language', { locale: 'en', back: 'https://evil.example' })).location).toBe('/');
    expect((await world.browser.post('/language', { locale: 'fr' })).status).toBe(400);
  });

  it('cookie with an invalid value falls back to Portuguese', async () => {
    const world = setup();
    world.browser.cookies.set('mp_locale', 'xx');
    expect((await world.browser.get('/sign-in')).html).toContain('Entrar como…');
  });
});

describe('screens in English', () => {
  it('the chat warning and the vote buttons', async () => {
    const world = setup();
    await signedInEnglish(world);
    await world.browser.post('/statement/chat', { question: 'what is my balance?' });
    const chat = await world.browser.get('/statement?tab=chat');
    // The apostrophe is escaped in the HTML.
    expect(chat.html).toContain('This chat is sent to Amplitude Agent Analytics for analysis. Don&#39;t type personal data.');
    expect(chat.html).toContain('aria-label="Helpful"');
    expect(chat.html).toContain('aria-label="Not helpful"');
  });

  it("home, navigation and money in the language's format", async () => {
    const world = setup();
    await world.request('POST', `/api/accounts/${world.personAccount.id}/deposits`, { amountCents: 123_456 }, 'i18n-dep-1');
    await signedInEnglish(world);
    const home = await world.browser.get('/');
    expect(home.html).toContain('Hi, Marina');
    expect(home.html).toContain('Available balance');
    expect(home.html).toContain('R$1,234.56');
    expect(home.html).toContain('Talk to your statement,');
    expect(home.html).toContain('>Statement<');
    expect(home.html).toContain('Sign out');

    const statement = await world.browser.get('/statement');
    expect(statement.html).toContain('Money in');
    expect(statement.html).toContain('>Deposit<'); // title = translated kind (no payer name)
    expect(statement.html).toContain('>Income · ');
    expect(statement.html).toContain('>Today<');
  });

  it('Pix: amount typed in English format, translated error and POST in cents', async () => {
    const world = setup();
    await signedInEnglish(world);
    const key = encodeURIComponent(VALID_CNPJ);
    expect((await world.browser.get(`/pix/amount?key=${key}`)).html).toContain('How much?');

    const wrongFormat = await world.browser.get(`/pix/confirm?key=${key}&amount=12,50`);
    expect(wrongFormat.status).toBe(400);
    expect(wrongFormat.html).toContain('Invalid amount. Use the format 1,234.56.');

    const confirm = await world.browser.get(`/pix/confirm?key=${key}&amount=12.50`);
    expect(confirm.html).toContain('R$12.50');
    expect(hiddenValue(confirm.html, 'cents')).toBe('1250');

    const sent = await world.browser.post('/pix', {
      key: VALID_CNPJ,
      cents: '1250',
      idempotencyKey: hiddenValue(confirm.html, 'idempotencyKey'),
    });
    expect(sent.status).toBe(422);
    expect(sent.html).toContain('Insufficient balance for this operation.');
    expect(sent.html).toContain('amount=12.50'); // "Change amount" goes back with the amount in the language's format
  });

  it('Pix keys: notices and domain errors in English', async () => {
    const world = setup();
    await signedInEnglish(world);
    const duplicate = await world.browser.post('/pix/keys', { email: 'marina@example.com' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.html).toContain('This Pix key is already registered.');

    const created = await world.browser.post('/pix/keys', { email: 'marina.new@example.com' });
    expect((await world.browser.get(created.location ?? '')).html).toContain('Key added. You can now receive Pix with it.');
  });

  it('translated error page, without exposing the id', async () => {
    const world = setup();
    await signedInEnglish(world);
    const missingId = '00000000-0000-4000-8000-000000000000';
    const notFound = await world.browser.get(`/pix/receipt/${missingId}`);
    expect(notFound.status).toBe(404);
    expect(notFound.html).toContain('Something went wrong');
    expect(notFound.html).toContain("We couldn&#39;t find what you were looking for.");
    expect(notFound.html).not.toContain(`: ${missingId}`); // the message doesn't carry the id (the API does)
    expect((await world.browser.get('/nao-existe')).html).toContain('Page or route not found.');
  });

  it('agents answer in English (chat and summary)', async () => {
    const world = setup();
    await world.request('POST', `/api/accounts/${world.personAccount.id}/deposits`, { amountCents: 50_000 }, 'i18n-dep-2');
    await signedInEnglish(world);

    const chat = await world.browser.get('/statement?tab=chat');
    expect(chat.html).toContain('How much did I spend on transport this month?');
    await world.browser.post('/statement/chat', { question: "What's my balance?" });
    const answered = await world.browser.get('/statement?tab=chat');
    expect(answered.html).toContain('Your balance is now R$500.00.');
    expect(answered.html).toContain('Agent · demo mode');

    const summary = await world.browser.get('/summary?period=7d');
    expect(summary.html).toContain('Your summary');
    expect(summary.html).toContain('In the last 7 days, R$500.00 came in');
  });
});

describe('income and expense kinds in the statement', () => {
  it('sale, fee and Pix to another bank show up translated', async () => {
    const world = setup();
    const { services } = world.container;
    const merchantId = services.customers.list({ page: 1, limit: 10 }).items.find((item) => item.type === 'PJ')?.id ?? '';
    const merchantAccount = services.accounts.list({ customerId: merchantId }, { page: 1, limit: 1 }).items[0];
    const charge = services.charges.create(merchantAccount?.id ?? '', { amountCents: 10_000, method: 'CREDIT', installments: 3, description: 'Mesa' });
    services.charges.pay(charge.id, 'kind-web-pay-1');
    await world.request('POST', `/api/accounts/${world.personAccount.id}/deposits`, { amountCents: 5_000 }, 'kind-web-dep');
    await world.request(
      'POST',
      '/api/pix/transfers',
      { fromAccountId: world.personAccount.id, pixKey: 'alguem@outrobanco.com', amountCents: 1_000, description: 'Presente' },
      'kind-web-pix',
    );

    await world.browser.post('/sign-in', { customerId: merchantId });
    await world.browser.post('/language', { locale: 'en', back: '/' });
    const merchantStatement = (await world.browser.get('/statement')).html;
    expect(merchantStatement).toContain('Sale: Mesa');
    expect(merchantStatement).toContain('Sale fee: Mesa');

    await world.browser.post('/sign-in', { customerId: world.person.id });
    const personStatement = (await world.browser.get('/statement')).html;
    expect(personStatement).toContain('Pix sent: Presente');
    expect(personStatement).not.toContain('Destinatário');
  });

  it('old row, written before the `kind` column, uses the default kind', async () => {
    const world = setup();
    const now = new Date().toISOString();
    world.db
      .prepare(
        `INSERT INTO transactions (id, account_id, type, kind, direction, amount_cents, balance_after_cents, status,
           category, description, counterparty_name, idempotency_key, related_transaction_id, created_at, updated_at)
         VALUES ('11111111-1111-4111-8111-111111111111', ?, 'DEPOSIT', NULL, 'CREDIT', 100, 100, 'COMPLETED', 'INCOME', '', NULL, NULL, NULL, ?, ?)`,
      )
      .run(world.personAccount.id, now, now);
    const response = await world.request('GET', '/api/transactions/11111111-1111-4111-8111-111111111111');
    expect(response.body.data).toMatchObject({ kind: 'DEPOSIT', type: 'DEPOSIT' });
  });
});

describe('API', () => {
  it('stays in Portuguese even with the English cookie', async () => {
    const world = setup();
    const response = await world.app.request('/api/pix/transfers', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'i18n-api-1', cookie: 'mp_locale=en', host: 'localhost:3000' },
      body: JSON.stringify({ fromAccountId: world.personAccount.id, pixKey: VALID_CNPJ, amountCents: 100 }),
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: 'INSUFFICIENT_FUNDS', message: 'Saldo insuficiente para esta operação.' },
    });
  });
});
