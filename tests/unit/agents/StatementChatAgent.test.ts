/**
 * What it is: tests of the statement agent — demo mode, persistence, context, fallback and guardrails.
 */
import { describe, expect, it } from 'vitest';
import type { ChatRequest, IChatLlmClient } from '../../../src/agents/IChatLlmClient.ts';
import { MockChatLlmClient } from '../../../src/agents/MockChatLlmClient.ts';
import { StatementChatAgent } from '../../../src/agents/StatementChatAgent.ts';
import { NotFoundError } from '../../../src/domain/errors.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { InMemoryChatRepository } from '../../fakes/InMemoryChatRepository.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

/** Account with salary, Uber, 99 and groceries — enough for the mock's questions. */
function setup(llm: IChatLlmClient = new MockChatLlmClient(), timeoutMs?: number) {
  const world = createFakeWorld();
  const { ledger } = world.services;
  const accountId = world.personAccount.id;
  ledger.record({
    accountId,
    type: 'PIX_IN',
    direction: 'CREDIT',
    amount: Money.fromCents(500_000),
    category: 'INCOME',
    description: 'Salário',
    counterpartyName: 'Nuvem Tecnologia',
  });
  const spend = (cents: number, category: 'TRANSPORT' | 'FOOD', merchant: string) =>
    ledger.record({
      accountId,
      type: 'CARD_PURCHASE',
      direction: 'DEBIT',
      amount: Money.fromCents(cents),
      category,
      description: 'Compra no débito',
      counterpartyName: merchant,
    });
  spend(2_350, 'TRANSPORT', 'Uber');
  spend(1_890, 'TRANSPORT', 'Uber');
  spend(1_200, 'TRANSPORT', '99');
  spend(23_490, 'FOOD', 'Mercado Central');

  const chats = new InMemoryChatRepository();
  const agent = new StatementChatAgent(world.services.insights, chats, llm, new MockChatLlmClient(), world.tracker, timeoutMs);
  return { ...world, chats, agent, accountId };
}

describe('MockChatLlmClient (demo mode)', () => {
  it('"quanto gastei com transporte" adds up the category', async () => {
    const { agent, accountId } = setup();
    const reply = await agent.ask(accountId, 'Quanto gastei com transporte este mês?');
    expect(reply.content).toContain('Neste mês, você gastou R$ 54,40 com transporte em 3 lançamentos.');
    expect(reply.content).toContain('O maior foi de R$ 23,50 em Uber');
  });

  it('recognizes the recipient\'s name ("Uber") even without accent/uppercase', async () => {
    const { agent, accountId } = setup();
    const reply = await agent.ask(accountId, 'quanto paguei ao uber?');
    expect(reply.content).toContain('você gastou R$ 42,40 com Uber em 2 lançamentos');
  });

  it('largest expense, balance, income and help', async () => {
    const { agent, accountId } = setup();
    expect((await agent.ask(accountId, 'Qual foi meu maior gasto?')).content).toContain('R$ 234,90 em Mercado Central');
    expect((await agent.ask(accountId, 'qual meu saldo?')).content).toBe('Seu saldo agora é de R$ 4.710,70.');
    expect((await agent.ask(accountId, 'quanto recebi de salário?')).content).toContain('você recebeu R$ 5.000,00');
    expect((await agent.ask(accountId, 'me conta uma piada')).content).toContain('modo demonstração');
  });
});

describe('StatementChatAgent', () => {
  it('stores question and answer in the current conversation', async () => {
    const { agent, accountId } = setup();
    await agent.ask(accountId, 'qual meu saldo?');
    const messages = agent.conversation(accountId);
    expect(messages.map((message) => [message.role, message.source])).toEqual([
      ['user', null],
      ['assistant', 'mock'],
    ]);
  });

  it('sends the history as context and "New conversation" resets the context', async () => {
    const requests: ChatRequest[] = [];
    const spyLlm: IChatLlmClient = {
      source: 'llm',
      reply: async (request) => {
        requests.push(request);
        return 'Ok.';
      },
    };
    const { agent, accountId } = setup(spyLlm);
    await agent.ask(accountId, 'Primeira pergunta');
    await agent.ask(accountId, 'E no mês passado?');
    expect(requests[1]?.history).toEqual([
      { role: 'user', content: 'Primeira pergunta' },
      { role: 'assistant', content: 'Ok.' },
    ]);

    agent.startNewConversation(accountId);
    await agent.ask(accountId, 'Recomeçando');
    expect(requests[2]?.history).toEqual([]);
    expect(agent.conversation(accountId)).toHaveLength(2);
  });

  it('LLM with an error or slow falls back to demo mode', async () => {
    const failing: IChatLlmClient = {
      source: 'llm',
      reply: async () => {
        throw new Error('fora do ar');
      },
    };
    const { agent, accountId } = setup(failing);
    expect((await agent.ask(accountId, 'qual meu saldo?')).source).toBe('mock');

    const slow: IChatLlmClient = { source: 'llm', reply: () => new Promise((resolve) => setTimeout(() => resolve('tarde.'), 1_000)) };
    const slowWorld = setup(slow, 20);
    expect((await slowWorld.agent.ask(slowWorld.accountId, 'qual meu saldo?')).source).toBe('mock');
  });

  it('does not send demo-mode answers with real names back to the live model', async () => {
    const requests: ChatRequest[] = [];
    let calls = 0;
    const flaky: IChatLlmClient = {
      source: 'llm',
      reply: async (request) => {
        requests.push(request);
        if (calls++ === 0) throw new Error('fora do ar');
        return 'Ok.';
      },
    };
    const { agent, accountId } = setup(flaky);
    // The demo answer names the merchant ("Mercado Central"); the live model must not see that name.
    expect((await agent.ask(accountId, 'Qual foi meu maior gasto?')).content).toContain('Mercado Central');
    await agent.ask(accountId, 'E o segundo maior?');

    expect(requests[1]?.history[1]).toEqual({ role: 'assistant', content: '(demo answer omitted)' });
    const sent = JSON.stringify(requests[1]?.history);
    for (const name of ['Mercado Central', 'Uber', '99', 'Nuvem Tecnologia']) expect(sent).not.toContain(name);
  });

  it('keeps an answer from the live model word for word in the history', async () => {
    const requests: ChatRequest[] = [];
    const spyLlm: IChatLlmClient = {
      source: 'llm',
      reply: async (request) => {
        requests.push(request);
        return 'Você gastou R$ 10,00 com café.';
      },
    };
    const { agent, accountId } = setup(spyLlm);
    await agent.ask(accountId, 'Primeira');
    await agent.ask(accountId, 'Segunda');

    expect(requests[1]?.history[1]).toEqual({ role: 'assistant', content: 'Você gastou R$ 10,00 com café.' });
  });

  it('resposta limitada a 5 frases', async () => {
    const chatty: IChatLlmClient = { source: 'llm', reply: async () => 'Um. Dois. Três. Quatro. Cinco. Seis. Sete.' };
    const { agent, accountId } = setup(chatty);
    expect((await agent.ask(accountId, 'oi')).content).toBe('Um. Dois. Três. Quatro. Cinco.');
  });

  it('analytics without the question text; a nonexistent account stores nothing', async () => {
    const { agent, accountId, tracker, chats } = setup();
    tracker.events.length = 0;
    await agent.ask(accountId, 'Meu e-mail é ana@example.com, qual meu saldo?');
    expect(tracker.events).toEqual([
      { event: 'statement_agent_question_asked', properties: { accountId, source: 'mock', turn: 1 } },
    ]);
    const before = chats.messages.length;
    await expect(agent.ask('nao-existe', 'oi')).rejects.toThrow(NotFoundError);
    expect(chats.messages).toHaveLength(before);
  });
});

describe('demo mode in English and period expressions', () => {
  it("answers in English, with amounts in the language's format", async () => {
    const { agent, accountId } = setup();
    const total = await agent.ask(accountId, 'How much did I spend on transport this month?', 'en');
    expect(total.content).toContain('This month, you spent R$54.40 on transport across 3 entries.');
    expect(total.content).toContain('The largest was R$23.50 at Uber');
    expect((await agent.ask(accountId, "What's my balance?", 'en')).content).toBe('Your balance is now R$4,710.70.');
    expect((await agent.ask(accountId, 'How much did I pay Uber?', 'en')).content).toContain('you spent R$42.40 on Uber across 2 entries');
    expect((await agent.ask(accountId, 'What was my largest expense?', 'en')).content).toContain('R$234.90 at Mercado Central');
    expect((await agent.ask(accountId, 'tell me a joke', 'en')).content).toContain('demo mode');
  });

  it('"últimos 30 dias" / "last 30 days" is a period, not "latest entries"', async () => {
    const { agent, accountId } = setup();
    expect((await agent.ask(accountId, 'Quanto gastei com transporte nos últimos 30 dias?')).content).toContain(
      'Nos últimos 30 dias, você gastou R$ 54,40 com transporte',
    );
    expect((await agent.ask(accountId, 'How much did I spend on transport in the last 30 days?', 'en')).content).toContain(
      'In the last 30 days, you spent R$54.40 on transport',
    );
    expect((await agent.ask(accountId, 'quais foram meus últimos lançamentos?')).content).toContain('Seus últimos lançamentos');
    expect((await agent.ask(accountId, 'What were my last transactions?', 'en')).content).toContain('Your latest entries');
  });
});
