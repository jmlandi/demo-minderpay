/**
 * What it is: integration tests of the Pix screens' edge cases through HTTP: missing key or amount,
 * unknown recipient, default description, and a transfer the balance cannot cover.
 * Why it exists: the happy paths are covered in pix.test.ts and pix-keys-web.test.ts.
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

async function setup(balanceCents: number) {
  const testApp = createTestApp();
  const { services } = testApp.container;
  const payer = services.customers.create(personInput({ name: 'Marina Duarte', document: OTHER_VALID_CPF }));
  const payerAccount = services.accounts.open(payer.id);
  const merchant = services.customers.create(personInput({ type: 'PJ', name: 'Café Bom Grão', document: VALID_CNPJ }));
  const merchantAccount = services.accounts.open(merchant.id);
  if (balanceCents > 0) {
    services.ledger.deposit(payerAccount.id, Money.fromCents(balanceCents), 'Depósito', 'deposit-web-1');
  }
  services.pixKeys.register(merchantAccount.id, { keyType: 'EMAIL', keyValue: 'loja@example.com' });
  const browser = createBrowser(testApp.app);
  await browser.post('/entrar', { customerId: payer.id });
  return { ...testApp, browser };
}

describe('Pix screens: missing or unknown input', () => {
  it('the amount step without a key goes back with an error', async () => {
    const { browser } = await setup(0);
    expect((await browser.get('/pix/valor')).status).toBe(400);
  });

  it('the confirmation step without a key goes back to step 1', async () => {
    const { browser } = await setup(0);
    expect(await browser.get('/pix/confirmar?valor=12,50')).toMatchObject({ status: 302, location: '/pix' });
  });

  it('the confirmation step with a malformed key goes back to step 1', async () => {
    const { browser } = await setup(0);
    expect(await browser.get('/pix/confirmar?chave=abc&valor=12,50')).toMatchObject({
      status: 302,
      location: '/pix',
    });
  });

  it('the confirmation step without an amount is rejected', async () => {
    const { browser } = await setup(0);
    expect((await browser.get('/pix/confirmar?chave=loja%40example.com')).status).toBe(400);
  });

  it('the confirmation step without a description uses the default one', async () => {
    const { browser } = await setup(0);
    const response = await browser.get('/pix/confirmar?chave=loja%40example.com&valor=12,50');
    expect(response.status).toBe(200);
    expect(response.html).toContain('Café Bom Grão');
  });
});

describe('Pix send: failures', () => {
  it('sending to a malformed key is rejected, not a receipt', async () => {
    const { browser } = await setup(10_000);
    const response = await browser.post('/pix', {
      chave: 'abc',
      centavos: '1250',
      idempotencyKey: '7f3c2a10-4b1e-4d8a-9c2f-111111111111',
    });
    expect(response.location).toBeNull();
    expect(response.status).toBe(400);
  });

  it('a transfer above the balance goes back to the confirmation with a 422', async () => {
    const { browser } = await setup(1000);
    const response = await browser.post('/pix', {
      chave: 'loja@example.com',
      centavos: '5000',
      descricao: 'Almoço',
      idempotencyKey: '7f3c2a10-4b1e-4d8a-9c2f-222222222222',
    });
    expect(response.status).toBe(422);
    expect(response.html).toContain('Almoço');
  });
});
