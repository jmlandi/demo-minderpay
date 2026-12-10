/**
 * What it is: integration tests of the SCREENS — cookie sign-in, SSR pages, Pix flow, Charge,
 *   Cards and agent, going through route → controller → service → SQLite.
 */
import { describe, expect, it } from 'vitest';
import { OTHER_VALID_CPF, personInput, VALID_CNPJ } from '../fixtures.ts';
import { createTestApp } from './testApp.ts';

/** Minimal browser: keeps the session cookie and doesn't follow redirects (so we can inspect them). */
function createBrowser(app: ReturnType<typeof createTestApp>['app']) {
  let cookie = '';
  async function send(method: 'GET' | 'POST', path: string, form?: Record<string, string>) {
    const headers: Record<string, string> = cookie ? { cookie, host: 'localhost:3000' } : { host: 'localhost:3000' };
    if (form) headers['content-type'] = 'application/x-www-form-urlencoded';
    const response = await app.request(path, { method, headers, body: form ? new URLSearchParams(form) : undefined });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0] ?? '';
    return { status: response.status, location: response.headers.get('location'), html: await response.text() };
  }
  return { get: (path: string) => send('GET', path), post: (path: string, form: Record<string, string> = {}) => send('POST', path, form) };
}

/** Two customers with accounts; the PF has R$ 500,00 and the PJ has a CNPJ Pix key. */
function setup() {
  const testApp = createTestApp();
  const { services } = testApp.container;
  const person = services.customers.create(personInput({ name: 'Marina Duarte', document: OTHER_VALID_CPF }));
  const personAccount = services.accounts.open(person.id);
  const merchant = services.customers.create(personInput({ type: 'PJ', name: 'Café Bom Grão', document: VALID_CNPJ }));
  const merchantAccount = services.accounts.open(merchant.id);
  services.pixKeys.register(merchantAccount.id, { keyType: 'CNPJ', keyValue: VALID_CNPJ });
  return { ...testApp, browser: createBrowser(testApp.app), person, personAccount, merchant, merchantAccount };
}

async function signIn(world: ReturnType<typeof setup>, customerId: string) {
  const response = await world.browser.post('/entrar', { customerId });
  expect(response).toMatchObject({ status: 302, location: '/boas-vindas' });
}

async function deposit(world: ReturnType<typeof setup>, cents: number) {
  await world.request('POST', `/api/accounts/${world.personAccount.id}/deposits`, { amountCents: cents }, `web-deposit-${cents}`);
}

/** Extracts the value of an <input type="hidden" name="..."> from the HTML. */
function hiddenValue(html: string, name: string): string {
  const match = new RegExp(`name="${name}" value="([^"]*)"`).exec(html);
  if (!match?.[1]) throw new Error(`campo ${name} não encontrado`);
  return match[1];
}

describe('session', () => {
  it('without sign-in, the screens redirect to "Sign in as…"', async () => {
    const { browser } = setup();
    expect(await browser.get('/')).toMatchObject({ status: 302, location: '/entrar' });
    expect(await browser.get('/extrato')).toMatchObject({ status: 302, location: '/entrar' });
  });

  it('"Sign in as…" lists customers with a masked document', async () => {
    const world = setup();
    const { html } = await world.browser.get('/entrar');
    expect(html).toContain('Marina Duarte');
    expect(html).toContain('Lojista');
    expect(html).not.toContain(world.person.document.value);
  });

  it('sign in and sign out', async () => {
    const world = setup();
    await signIn(world, world.person.id);
    const home = await world.browser.get('/');
    expect(home.status).toBe(200);
    expect(home.html).toContain('Oi, Marina');
    expect(await world.browser.post('/sair')).toMatchObject({ status: 302, location: '/entrar' });
    expect((await world.browser.get('/')).location).toBe('/entrar');
  });
});

describe('screens', () => {
  it('home shows balance, shortcuts, recent transactions and the agent card', async () => {
    const world = setup();
    await deposit(world, 50_000);
    await signIn(world, world.person.id);
    const { html } = await world.browser.get('/');
    expect(html).toContain('R$ 500,00');
    expect(html).toContain('hide-balance'); // hide balance without JS
    expect(html).toContain('href="/pix"');
    expect(html).toContain('Depósito');
    expect(html).toContain('Converse com seu extrato,');
    expect(html).toContain('href="/extrato?aba=conversar"');
  });

  it('statement groups by day and filters money in/out', async () => {
    const world = setup();
    await deposit(world, 50_000);
    await signIn(world, world.person.id);
    expect((await world.browser.get('/extrato')).html).toContain('Hoje');
    expect((await world.browser.get('/extrato?direcao=saidas')).html).toContain('Nenhuma transação');
  });

  it('no page uses inline style', async () => {
    const world = setup();
    await signIn(world, world.person.id);
    for (const path of ['/', '/extrato', '/pix', '/cobrar', '/cartoes', '/resumo?periodo=7d']) {
      const { status, html } = await world.browser.get(path);
      expect(status, path).toBe(200);
      expect(html, path).not.toMatch(/\sstyle=/);
    }
  });

  it('an error on a screen becomes an HTML page; the API keeps JSON', async () => {
    const world = setup();
    await signIn(world, world.person.id);
    const page = await world.browser.get('/nao-existe');
    expect(page.status).toBe(404);
    expect(page.html).toContain('Algo não deu certo');
    expect((await world.request('GET', '/api/nao-existe')).body.error.code).toBe('NOT_FOUND');
  });
});

describe('Pix flow', () => {
  it('an invalid key goes back to step 1 with the message in the field', async () => {
    const world = setup();
    await signIn(world, world.person.id);
    const response = await world.browser.get('/pix/valor?chave=123');
    expect(response.status).toBe(400);
    expect(response.html).toContain('Chave Pix de telefone inválida');
  });

  it("key → amount → confirm → receipt; a double click doesn't send two Pix", async () => {
    const world = setup();
    await deposit(world, 50_000);
    await signIn(world, world.person.id);

    const amountStep = await world.browser.get(`/pix/valor?chave=${encodeURIComponent(VALID_CNPJ)}`);
    expect(amountStep.html).toContain('Café Bom Grão');

    const confirm = await world.browser.get(`/pix/confirmar?chave=${encodeURIComponent(VALID_CNPJ)}&valor=123,45&descricao=Caf%C3%A9`);
    expect(confirm.html).toContain('R$ 123,45');
    expect(hiddenValue(confirm.html, 'centavos')).toBe('12345'); // the POST doesn't depend on the language format
    const form = {
      chave: hiddenValue(confirm.html, 'chave'),
      centavos: hiddenValue(confirm.html, 'centavos'),
      descricao: hiddenValue(confirm.html, 'descricao'),
      idempotencyKey: hiddenValue(confirm.html, 'idempotencyKey'),
    };

    const first = await world.browser.post('/pix', form);
    const second = await world.browser.post('/pix', form);
    expect(first.status).toBe(302);
    expect(second.location).toBe(first.location);

    const receipt = await world.browser.get(first.location ?? '');
    expect(receipt.html).toContain('Pix enviado');
    expect(receipt.html).toContain('Café Bom Grão');
    const balance = await world.request('GET', `/api/accounts/${world.personAccount.id}/balance`);
    expect(balance.body.data.balanceCents).toBe(50_000 - 12_345);
  });

  it('an invalid amount goes back to step 2; insufficient balance shows up on the confirmation', async () => {
    const world = setup();
    await signIn(world, world.person.id);
    const key = encodeURIComponent(VALID_CNPJ);
    const badAmount = await world.browser.get(`/pix/confirmar?chave=${key}&valor=12.5`);
    expect(badAmount.status).toBe(400);
    expect(badAmount.html).toContain('Valor inválido');

    const confirm = await world.browser.get(`/pix/confirmar?chave=${key}&valor=10,00`);
    const result = await world.browser.post('/pix', {
      chave: VALID_CNPJ,
      centavos: hiddenValue(confirm.html, 'centavos'),
      idempotencyKey: hiddenValue(confirm.html, 'idempotencyKey'),
    });
    expect(result.status).toBe(422);
    expect(result.html).toContain('Saldo insuficiente');
  });

  it("another account's receipt is 404", async () => {
    const world = setup();
    await deposit(world, 50_000);
    const sent = await world.request(
      'POST',
      '/api/pix/transfers',
      { fromAccountId: world.personAccount.id, pixKey: VALID_CNPJ, amountCents: 100, description: 'x' },
      'pix-web-0001',
    );
    await signIn(world, world.merchant.id);
    expect((await world.browser.get(`/pix/comprovante/${sent.body.data.id}`)).status).toBe(404);
  });
});

describe('Charge', () => {
  it('shows fee and net before confirming; creates and simulates the payment', async () => {
    const world = setup();
    await signIn(world, world.merchant.id);
    const quote = await world.browser.get('/cobrar?valor=100,00&metodo=CREDIT&parcelas=3&descricao=Mesa');
    expect(quote.html).toContain('R$ 6,12');
    expect(quote.html).toContain('R$ 93,88');

    expect(hiddenValue(quote.html, 'centavos')).toBe('10000');
    const created = await world.browser.post('/cobrar', { centavos: '10000', metodo: 'CREDIT', parcelas: '3', descricao: 'Mesa' });
    expect(created).toMatchObject({ status: 302, location: '/cobrar?ok=criada' });

    const list = await world.browser.get('/cobrar?ok=criada');
    const payAction = /action="(\/cobrar\/[^"]+\/pagar)"/.exec(list.html)?.[1] ?? '';
    const payKey = /name="idempotencyKey" value="([^"]+)"/.exec(list.html)?.[1] ?? '';
    expect((await world.browser.post(payAction, { idempotencyKey: payKey })).location).toBe('/cobrar?ok=paga');
    expect((await world.browser.get('/cobrar')).html).toContain('Paga');
    const balance = await world.request('GET', `/api/accounts/${world.merchantAccount.id}/balance`);
    expect(balance.body.data.balanceCents).toBe(9388);
  });

  it('debit in installments shows the error instead of the simulation', async () => {
    const world = setup();
    await signIn(world, world.merchant.id);
    const response = await world.browser.get('/cobrar?valor=50&metodo=DEBIT&parcelas=2');
    expect(response.status).toBe(400);
    expect(response.html).toContain('Só crédito e link de pagamento podem ser parcelados');
  });

  it("can't act on another account's charge (404)", async () => {
    const world = setup();
    const charge = world.container.services.charges.create(world.merchantAccount.id, {
      amountCents: 1000,
      method: 'PIX',
      installments: 1,
      description: 'Outra conta',
    });
    await signIn(world, world.person.id);
    expect((await world.browser.post(`/cobrar/${charge.id}/cancelar`)).status).toBe(404);
  });
});

describe('Cards and agent', () => {
  it('requests a virtual card, blocks and unblocks it', async () => {
    const world = setup();
    await signIn(world, world.person.id);
    expect((await world.browser.get('/cartoes')).html).toContain('Pedir cartão virtual');
    await world.browser.post('/cartoes');
    const list = await world.browser.get('/cartoes?ok=emitido');
    expect(list.html).toMatch(/•••• \d{4}/);

    const blockAction = /action="(\/cartoes\/[^"]+\/bloquear)"/.exec(list.html)?.[1] ?? '';
    expect((await world.browser.post(blockAction)).location).toBe('/cartoes?ok=bloqueado');
    expect((await world.browser.get('/cartoes')).html).toContain('Desbloquear cartão');
  });

  it("the agent summary uses the session's account and shows the numbers", async () => {
    const world = setup();
    await deposit(world, 50_000);
    await signIn(world, world.person.id);
    const { status, html } = await world.browser.get('/resumo?periodo=7d&pergunta=Como%20estou%3F');
    expect(status).toBe(200);
    expect(html).toMatch(/Seu saldo agora é de R\$\s500,00\./); // \s accepts the non-breaking space
    expect(html).toContain('Como estou?');
    expect(html).toContain('modo demonstração');
  });
});
