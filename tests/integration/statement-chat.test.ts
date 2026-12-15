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
  await browser.post('/sign-in', { customerId });
  return browser;
}

describe('Statement "Chat" tab', () => {
  it('tabs, intro and suggestions by customer type', async () => {
    const world = await setup();
    const browser = await signedIn(world, world.person.id);
    const page = await browser.get('/statement?tab=chat');
    expect(page.html).toContain('Conversar com o agente');
    expect(page.html).toContain('Converse com seu extrato, entenda seu dinheiro melhor que ninguém.');
    expect(page.html).toContain('Quanto gastei com transporte este mês?');

    const merchantBrowser = await signedIn(world, world.merchant.id);
    expect((await merchantBrowser.get('/statement?tab=chat')).html).toContain('Quanto recebi em vendas este mês?');
  });

  it('question → redirect → question and answer on screen; "New conversation" clears', async () => {
    const world = await setup();
    const browser = await signedIn(world, world.person.id);
    const asked = await browser.post('/statement/chat', { question: 'qual meu saldo?' });
    expect(asked).toMatchObject({ status: 302, location: '/statement?tab=chat#latest' });

    const page = await browser.get('/statement?tab=chat');
    expect(page.html).toContain('qual meu saldo?');
    expect(page.html).toMatch(/Seu saldo agora é de R\$\s750,00\./);
    expect(page.html).toContain('id="latest"');

    await browser.post('/statement/chat/new');
    expect((await browser.get('/statement?tab=chat')).html).not.toContain('qual meu saldo?');
  });

  it('each account only sees its own conversation', async () => {
    const world = await setup();
    const marina = await signedIn(world, world.person.id);
    await marina.post('/statement/chat', { question: 'a question from Marina' });
    const cafe = await signedIn(world, world.merchant.id);
    expect((await cafe.get('/statement?tab=chat')).html).not.toContain('a question from Marina');
  });

  it('empty question is rejected (400)', async () => {
    const world = await setup();
    const browser = await signedIn(world, world.person.id);
    expect((await browser.post('/statement/chat', { question: '   ' })).status).toBe(400);
  });
});

/** Signs in, asks one question and returns the browser and the id of the agent's answer (read from its vote form). */
async function askedOnce(world: Awaited<ReturnType<typeof setup>>) {
  const browser = await signedIn(world, world.person.id);
  await browser.post('/statement/chat', { question: 'qual meu saldo?' });
  const page = await browser.get('/statement?tab=chat');
  const messageId = /name="messageId" value="([^"]+)"/.exec(page.html)?.[1] ?? '';
  return { browser, messageId, page };
}

function storedVote(world: Awaited<ReturnType<typeof setup>>, messageId: string) {
  return world.db.prepare('SELECT feedback FROM agent_messages WHERE id = ?').pluck().get(messageId);
}

/** The aria-pressed state of the "up" or "down" button on the page. */
function pressed(html: string, value: 'up' | 'down') {
  return new RegExp(`value="${value}" aria-label="[^"]+" aria-pressed="(true|false)"`).exec(html)?.[1];
}

describe('Statement chat: thumbs up and down', () => {
  it('each answer has the two buttons in a plain POST form; questions have none', async () => {
    const world = await setup();
    const { messageId, page } = await askedOnce(world);
    expect(page.html.match(/action="\/statement\/chat\/feedback"/g)).toHaveLength(1);
    expect(page.html).toContain(`id="feedback-${messageId}"`);
    expect(page.html).toContain('aria-label="Útil"');
    expect(page.html).toContain('aria-label="Não ajudou"');
    expect(pressed(page.html, 'up')).toBe('false');
    expect(pressed(page.html, 'down')).toBe('false');
  });

  it('a vote on your own answer is stored, shown as chosen, and can change', async () => {
    const world = await setup();
    const { browser, messageId } = await askedOnce(world);

    const voted = await browser.post('/statement/chat/feedback', { messageId, value: 'up' });
    expect(voted).toMatchObject({ status: 302, location: `/statement?tab=chat#feedback-${messageId}` });
    const page = await browser.get('/statement?tab=chat');
    expect(page.status).toBe(200);
    expect(storedVote(world, messageId)).toBe('up');
    expect(pressed(page.html, 'up')).toBe('true');
    expect(pressed(page.html, 'down')).toBe('false');

    await browser.post('/statement/chat/feedback', { messageId, value: 'down' });
    expect(storedVote(world, messageId)).toBe('down');
    expect(pressed((await browser.get('/statement?tab=chat')).html, 'down')).toBe('true');
    expect(world.analytics.events.filter((e) => e.event === 'agent_feedback_given').map((e) => e.properties)).toEqual([
      { accountId: world.personAccount.id, agent: 'statement-chat', value: 'up' },
      { accountId: world.personAccount.id, agent: 'statement-chat', value: 'down' },
    ]);
  });

  it("another account's answer is 404 and stays without a vote", async () => {
    const world = await setup();
    const { messageId } = await askedOnce(world);
    const cafe = await signedIn(world, world.merchant.id);
    expect((await cafe.post('/statement/chat/feedback', { messageId, value: 'up' })).status).toBe(404);
    expect(storedVote(world, messageId)).toBeNull();
  });

  it('a bad value or a bad message id is 400', async () => {
    const world = await setup();
    const { browser, messageId } = await askedOnce(world);
    expect((await browser.post('/statement/chat/feedback', { messageId, value: 'maybe' })).status).toBe(400);
    expect((await browser.post('/statement/chat/feedback', { messageId: 'nope', value: 'up' })).status).toBe(400);
    expect(storedVote(world, messageId)).toBeNull();
  });
});

describe('Statement chat: data warning', () => {
  it('is always under the question field, before and after the first question', async () => {
    const world = await setup();
    const browser = await signedIn(world, world.person.id);
    const warning = 'Esta conversa é enviada ao Amplitude Agent Analytics para análise. Não digite dados pessoais.';
    expect((await browser.get('/statement?tab=chat')).html).toContain(warning);
    await browser.post('/statement/chat', { question: 'qual meu saldo?' });
    const html = (await browser.get('/statement?tab=chat')).html;
    expect(html).toContain(warning);
    expect(html).toContain('aria-describedby="chat-data-notice"');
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
