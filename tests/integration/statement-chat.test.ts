/**
 * What it is: integration tests of the statement agent — screen ("Chat" tab) and API.
 */
import { describe, expect, it } from 'vitest';
import { OTHER_VALID_CPF, personInput, VALID_CNPJ } from '../fixtures.ts';
import { createTestApp } from './testApp.ts';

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

async function setup() {
  const testApp = createTestApp();
  const { services } = testApp.container;
  const person = services.customers.create(personInput({ name: 'Marina Duarte', document: OTHER_VALID_CPF }));
  const personAccount = services.accounts.open(person.id);
  const merchant = services.customers.create(personInput({ type: 'PJ', name: 'Café Bom Grão', document: VALID_CNPJ }));
  services.accounts.open(merchant.id);
  await testApp.request('POST', `/api/accounts/${personAccount.id}/deposits`, { amountCents: 75_000 }, 'chat-deposit-1');
  return { ...testApp, person, personAccount, merchant };
}

async function signedIn(world: Awaited<ReturnType<typeof setup>>, customerId: string) {
  const browser = createBrowser(world.app);
  await browser.post('/entrar', { customerId });
  return browser;
}

describe('Statement "Chat" tab', () => {
  it('tabs, intro and suggestions by customer type', async () => {
    const world = await setup();
    const browser = await signedIn(world, world.person.id);
    const page = await browser.get('/extrato?aba=conversar');
    expect(page.html).toContain('Conversar com o agente');
    expect(page.html).toContain('Converse com seu extrato, entenda seu dinheiro melhor que ninguém.');
    expect(page.html).toContain('Quanto gastei com transporte este mês?');

    const merchantBrowser = await signedIn(world, world.merchant.id);
    expect((await merchantBrowser.get('/extrato?aba=conversar')).html).toContain('Quanto recebi em vendas este mês?');
  });

  it('question → redirect → question and answer on screen; "New conversation" clears', async () => {
    const world = await setup();
    const browser = await signedIn(world, world.person.id);
    const asked = await browser.post('/extrato/conversa', { pergunta: 'qual meu saldo?' });
    expect(asked).toMatchObject({ status: 302, location: '/extrato?aba=conversar#ultima' });

    const page = await browser.get('/extrato?aba=conversar');
    expect(page.html).toContain('qual meu saldo?');
    expect(page.html).toMatch(/Seu saldo agora é de R\$\s750,00\./);
    expect(page.html).toContain('id="ultima"');

    await browser.post('/extrato/conversa/nova');
    expect((await browser.get('/extrato?aba=conversar')).html).not.toContain('qual meu saldo?');
  });

  it('each account only sees its own conversation', async () => {
    const world = await setup();
    const marina = await signedIn(world, world.person.id);
    await marina.post('/extrato/conversa', { pergunta: 'pergunta da Marina' });
    const cafe = await signedIn(world, world.merchant.id);
    expect((await cafe.get('/extrato?aba=conversar')).html).not.toContain('pergunta da Marina');
  });

  it('empty question is rejected (400)', async () => {
    const world = await setup();
    const browser = await signedIn(world, world.person.id);
    expect((await browser.post('/extrato/conversa', { pergunta: '   ' })).status).toBe(400);
  });
});

describe('POST /api/agent/statement-chat', () => {
  it('answers and returns the conversation', async () => {
    const world = await setup();
    const response = await world.request('POST', '/api/agent/statement-chat', {
      accountId: world.personAccount.id,
      question: 'quanto recebi?',
    });
    expect(response.status).toBe(200);
    expect(response.body.data.reply).toMatchObject({ role: 'assistant', source: 'mock' });
    expect(response.body.data.reply.content).toContain('R$ 750,00');
    expect(response.body.data.conversation).toHaveLength(2);
  });

  it('404 for a nonexistent account', async () => {
    const world = await setup();
    const response = await world.request('POST', '/api/agent/statement-chat', {
      accountId: '00000000-0000-4000-8000-000000000000',
      question: 'oi',
    });
    expect(response.status).toBe(404);
  });
});
