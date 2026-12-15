/**
 * What it is: integration tests of the agent screens while a run is in progress: one run per account at a time,
 *   and the markup the loading animation needs.
 * Why it exists: a slow model call used to invite a second click, and each click was another paid call and another
 *   stored question. The guard must hold on the server, with no JavaScript, and the screens must carry the hooks
 *   public/js/agent.js uses.
 */
import { describe, expect, it, vi } from 'vitest';
import type { IChatLlmClient } from '../../src/agents/IChatLlmClient.ts';
import type { ILlmClient } from '../../src/agents/ILlmClient.ts';
import { OTHER_VALID_CPF, personInput } from '../fixtures.ts';
import { createTestApp } from './testApp.ts';

/** A statement client whose answers wait until the test lets them go. */
class SlowChatClient implements IChatLlmClient {
  readonly source = 'llm' as const;
  calls = 0;
  /** false: answers at once, for the tests that only look at a page. */
  held = true;
  private releases: Array<() => void> = [];
  reply(): Promise<string> {
    this.calls += 1;
    if (!this.held) return Promise.resolve('Resposta rápida.');
    return new Promise((resolve) => this.releases.push(() => resolve('Resposta devagar.')));
  }
  releaseAll(): void {
    for (const release of this.releases.splice(0)) release();
  }
}

/** Same, for the summary. */
class SlowSummaryClient implements ILlmClient {
  readonly source = 'llm' as const;
  calls = 0;
  held = true;
  private releases: Array<() => void> = [];
  summarize(): Promise<string> {
    this.calls += 1;
    if (!this.held) return Promise.resolve('Resumo rápido.');
    return new Promise((resolve) => this.releases.push(() => resolve('Resumo devagar.')));
  }
  releaseAll(): void {
    for (const release of this.releases.splice(0)) release();
  }
}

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
  return { get: (path: string) => send('GET', path), post: (path: string, form: Record<string, string> = {}) => send('POST', path, form) };
}

async function setup({ held = true }: { held?: boolean } = {}) {
  const chat = new SlowChatClient();
  const summary = new SlowSummaryClient();
  chat.held = held;
  summary.held = held;
  const testApp = createTestApp({ chatLlmClient: chat, llmClient: summary });
  const { services } = testApp.container;
  const person = services.customers.create(personInput({ name: 'Marina Duarte', document: OTHER_VALID_CPF }));
  const account = services.accounts.open(person.id);
  const browser = createBrowser(testApp.app);
  await browser.post('/sign-in', { customerId: person.id });
  return { ...testApp, chat, summary, account, browser };
}

const userQuestions = (world: Awaited<ReturnType<typeof setup>>) =>
  world.container.services.statementChat.conversation(world.account.id).filter((message) => message.role === 'user');

describe('one agent run per account at a time', () => {
  it('a second chat question while one runs is refused: LLM called once, one user message stored, redirect has busy=1', async () => {
    const world = await setup();
    const first = world.browser.post('/statement/chat', { question: 'primeira pergunta' });
    await vi.waitFor(() => expect(world.chat.calls).toBe(1));

    const second = await world.browser.post('/statement/chat', { question: 'segunda pergunta' });
    world.chat.releaseAll();
    const firstDone = await first;

    expect(second).toMatchObject({ status: 302, location: '/statement?tab=chat&busy=1#latest' });
    expect(firstDone.location).toBe('/statement?tab=chat#latest');
    expect(world.chat.calls).toBe(1);
    expect(userQuestions(world).map((message) => message.content)).toEqual(['primeira pergunta']);
  });

  it('the chat is free again once the answer is back', async () => {
    const world = await setup();
    const first = world.browser.post('/statement/chat', { question: 'primeira' });
    await vi.waitFor(() => expect(world.chat.calls).toBe(1));
    world.chat.releaseAll();
    await first;

    const second = world.browser.post('/statement/chat', { question: 'segunda' });
    await vi.waitFor(() => expect(world.chat.calls).toBe(2));
    world.chat.releaseAll();

    expect((await second).location).toBe('/statement?tab=chat#latest');
    expect(userQuestions(world)).toHaveLength(2);
  });

  it('the chat page shows the busy notice with busy=1', async () => {
    const world = await setup();
    const busy = await world.browser.get('/statement?tab=chat&busy=1');
    const plain = await world.browser.get('/statement?tab=chat');

    expect(busy.html).toMatch(/<p[^>]*role="status"[^>]*>Ainda estou respondendo sua pergunta anterior\. Aguarde um instante\./);
    expect(plain.html).not.toContain('Ainda estou respondendo');
  });

  it('a second summary question while one runs does not call the LLM and shows the notice', async () => {
    const world = await setup();
    const first = world.browser.get('/summary?period=7d&question=primeira');
    await vi.waitFor(() => expect(world.summary.calls).toBe(1));

    const second = await world.browser.get('/summary?period=7d&question=segunda');
    world.summary.releaseAll();
    const firstDone = await first;

    expect(world.summary.calls).toBe(1);
    expect(second.status).toBe(200);
    expect(second.html).toMatch(/<p[^>]*role="status"[^>]*>Ainda estou respondendo sua pergunta anterior\./);
    expect(second.html).not.toContain('Resumo devagar.');
    expect(firstDone.html).toContain('Resumo devagar.');
    expect(firstDone.html).not.toContain('Ainda estou respondendo');
  });

  it('a summary without a question is guarded too', async () => {
    const world = await setup();
    const first = world.browser.get('/summary?period=7d');
    await vi.waitFor(() => expect(world.summary.calls).toBe(1));

    const second = await world.browser.get('/summary?period=30d');
    world.summary.releaseAll();
    await first;

    expect(world.summary.calls).toBe(1);
    expect(second.html).toContain('Ainda estou respondendo');
  });

  it('a chat answer and a summary of the same account run together', async () => {
    const world = await setup();
    const chat = world.browser.post('/statement/chat', { question: 'pergunta' });
    await vi.waitFor(() => expect(world.chat.calls).toBe(1));

    const summary = world.browser.get('/summary?period=7d&question=outra');
    await vi.waitFor(() => expect(world.summary.calls).toBe(1));
    world.chat.releaseAll();
    world.summary.releaseAll();

    expect((await chat).location).toBe('/statement?tab=chat#latest');
    expect((await summary).html).toContain('Resumo devagar.');
  });

  it('the same account id in two workspaces is not blocked', async () => {
    // Each workspace builds its own container, so each has its own guard. Account ids come from each workspace's
    // own database, so the test holds one key in the first guard and asks the second guard for the same key.
    const one = createTestApp().container.agentRunGuard;
    const other = createTestApp().container.agentRunGuard;
    let release: () => void = () => undefined;
    const holding = one.tryRun('chat:same-account', () => new Promise<void>((resolve) => (release = resolve)));

    expect(await other.tryRun('chat:same-account', async () => 'ran')).toEqual({ ran: true, value: 'ran' });
    expect(await one.tryRun('chat:same-account', async () => 'ran')).toEqual({ ran: false });
    release();
    await holding;
  });
});

describe('screens carry what the loading animation needs', () => {
  it('chat page renders the hidden pending bubble with polite live region and both status texts', async () => {
    const world = await setup({ held: false });
    const html = (await world.browser.get('/statement?tab=chat')).html;

    expect(html).toMatch(/<li[^>]*class="[^"]*m-chat__pending[^"]*"[^>]*>/);
    const pending = /<li[^>]*data-agent-pending[^>]*>/.exec(html)?.[0] ?? '';
    expect(pending).toContain('hidden');
    expect(pending).toContain('aria-live="polite"');
    expect(pending).toContain('data-slow-text="Ainda calculando, quase lá…"');
    expect(html).toContain('O agente está lendo seu extrato…');
    expect(/<li[^>]*data-agent-user[^>]*>/.exec(html)?.[0]).toContain('hidden');
    expect(/<ol[^>]*data-agent-list[^>]*>/.exec(html)?.[0]).toContain('hidden'); // an empty chat still has its (hidden) list

    await world.browser.post('/language', { locale: 'en', back: '/' });
    const english = (await world.browser.get('/statement?tab=chat')).html;
    expect(english).toContain('The agent is reading your statement…');
    expect(english).toContain('data-slow-text="Still working, almost there…"');
  });

  it('every agent form has data-agent-form and every agent button a data-busy-label', async () => {
    const world = await setup({ held: false });
    const html = (await world.browser.get('/statement?tab=chat')).html;
    const forms = html.match(/<form[^>]*action="\/statement\/chat"[^>]*>[\s\S]*?<\/form>/g) ?? [];

    expect(forms).toHaveLength(4); // three suggestions and the question form
    for (const form of forms) {
      expect(form).toContain('data-agent-form');
      expect(form).toMatch(/<button[^>]*data-busy-label="Pensando…"/);
    }

    const summary = (await world.browser.get('/summary?period=7d')).html;
    const summaryForm = /<form[^>]*action="\/summary"[^>]*>[\s\S]*?<\/form>/.exec(summary)?.[0] ?? '';
    expect(summaryForm).toContain('data-agent-form');
    expect(summaryForm).toMatch(/<button[^>]*data-busy-label="Pensando…"/);
  });

  it('the summary chips and "New conversation" are locked while a run is on', async () => {
    const world = await setup({ held: false });
    await world.browser.post('/statement/chat', { question: 'oi' });

    const chat = (await world.browser.get('/statement?tab=chat')).html;
    expect(chat.match(/<a[^>]*href="\/summary\?period=[^>]*data-agent-lock/g)).toHaveLength(3);
    expect(chat).toMatch(/<button[^>]*data-agent-lock[^>]*>Nova conversa/);

    const summary = (await world.browser.get('/summary?period=7d')).html;
    expect(summary.match(/<a[^>]*href="\/summary\?period=[^>]*data-agent-lock/g)).toHaveLength(3);
  });

  it('summary page renders the hidden skeleton', async () => {
    const world = await setup({ held: false });
    const html = (await world.browser.get('/summary?period=7d')).html;

    const pending = /<div[^>]*data-agent-pending[^>]*>/.exec(html)?.[0] ?? '';
    expect(pending).toContain('hidden');
    expect(pending).toContain('aria-live="polite"');
    expect(pending).toContain('data-slow-text="Ainda calculando, quase lá…"');
    expect(html).toContain('m-skeleton__line');
    expect(html).toContain('O agente está lendo seu extrato…');
    expect(html).toMatch(/<div[^>]*data-agent-answer/);
  });

  it('AppLayout loads /static/js/agent.js with defer', async () => {
    const world = await setup({ held: false });
    const html = (await world.browser.get('/')).html;

    expect(html).toMatch(/<script src="\/static\/js\/agent\.js" defer(="")?><\/script>/);
  });
});
