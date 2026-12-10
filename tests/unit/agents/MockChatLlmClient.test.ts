/**
 * What it is: tests of MockChatLlmClient, the statement chat in demo mode (keyword rules, no LLM).
 * Why it exists: the demo chat answers without an API key, so each answer shape (total, largest, recent,
 *   summary, balance, empty account) is checked in both languages, with the numbers from the toolbox.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { MockChatLlmClient } from '../../../src/agents/MockChatLlmClient.ts';
import { createStatementToolbox } from '../../../src/agents/statementTools.ts';
import type { ChatRequest } from '../../../src/agents/IChatLlmClient.ts';
import type { Locale } from '../../../src/i18n/locales.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

/** Account with a salary of R$ 5.000,00 and R$ 289,30 of spending (Uber x2, 99, a grocery store). */
function statementWorld() {
  const world = createFakeWorld();
  const accountId = world.personAccount.id;
  const { ledger } = world.services;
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
  return { ...world, accountId, toolbox: createStatementToolbox(world.services.insights, accountId) };
}

/** Account with only a salary: no spending at all. */
function incomeOnlyWorld() {
  const world = createFakeWorld();
  const accountId = world.personAccount.id;
  world.services.ledger.record({
    accountId,
    type: 'PIX_IN',
    direction: 'CREDIT',
    amount: Money.fromCents(500_000),
    category: 'INCOME',
    description: 'Salário',
    counterpartyName: 'Nuvem Tecnologia',
  });
  return { ...world, accountId, toolbox: createStatementToolbox(world.services.insights, accountId) };
}

/** Brand-new account: no entries at all. */
function emptyWorld() {
  const world = createFakeWorld();
  const accountId = world.personAccount.id;
  return { ...world, accountId, toolbox: createStatementToolbox(world.services.insights, accountId) };
}

function ask(question: string, toolbox: ChatRequest['toolbox'], locale: Locale = 'pt-BR'): Promise<string> {
  return new MockChatLlmClient().reply({ conversationId: 'conversation-1', question, history: [], toolbox, locale });
}

describe('MockChatLlmClient in Portuguese', () => {
  it('answers the balance for "quanto tenho" with the balance after all spending', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('Quanto tenho na conta?', toolbox)).toBe('Seu saldo agora é de R$ 4.710,70.');
  });

  it('says money came "de" a named payer and "você recebeu" for a received amount', async () => {
    const { toolbox } = statementWorld();
    const answer = await ask('Quanto recebi da Nuvem?', toolbox);
    expect(answer).toContain('você recebeu R$ 5.000,00 de Nuvem Tecnologia em 1 lançamento.');
  });

  it('adds up spending with a named merchant and lists the largest single entry', async () => {
    const { toolbox } = statementWorld();
    const answer = await ask('Quanto gastei com Uber?', toolbox);
    expect(answer).toContain('você gastou R$ 42,40 com Uber em 2 lançamentos.');
    expect(answer).toContain('O maior foi de R$ 23,50');
  });

  it('uses the singular for a category with exactly one entry and adds no "largest" sentence', async () => {
    const { toolbox } = statementWorld();
    const answer = await ask('Quanto gastei com alimentação?', toolbox);
    expect(answer).toContain('você gastou R$ 234,90');
    expect(answer).toContain('em 1 lançamento.');
    expect(answer).not.toContain('O maior foi');
  });

  it('says "movimentaram" when a named payer comes with no money-in or money-out word', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('Uber?', toolbox)).toContain('movimentaram R$ 42,40 com Uber em 2 lançamentos.');
  });

  it('counts a salary question as money in, so the verb is "você recebeu"', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('Salário?', toolbox)).toContain('você recebeu R$ 5.000,00');
  });

  it('answers "qual foi minha maior entrada" with "A maior entrada"', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('Qual foi minha maior entrada?', toolbox)).toContain('A maior entrada nos últimos 30 dias foi de R$ 5.000,00');
  });

  it('answers "qual foi meu maior gasto" with "O maior gasto" when no direction word is given', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('Qual foi meu maior gasto?', toolbox)).toContain('O maior gasto nos últimos 30 dias foi de R$ 234,90');
  });

  it('says there is no largest entry when the category has none in the period', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('Qual foi meu maior gasto com lazer?', toolbox)).toBe('Não encontrei lançamentos nos últimos 30 dias.');
  });

  it('says nothing matched and suggests another period when a total has no entries', async () => {
    const { toolbox } = statementWorld();
    const answer = await ask('Quanto gastei com lazer?', toolbox);
    expect(answer).toContain('Não encontrei lançamentos com lazer nos últimos 30 dias.');
    expect(answer).toContain('"em todo o histórico"');
  });

  it('reads "última semana" as the last 7 days', async () => {
    const { toolbox } = statementWorld();
    const answer = await ask('Quanto gastei com transporte na última semana?', toolbox);
    expect(answer).toContain('Nos últimos 7 dias, você gastou R$ 54,40 com transporte em 3 lançamentos.');
  });

  it('reads "em todo o histórico" as the whole history', async () => {
    const { toolbox } = statementWorld();
    const answer = await ask('Quanto gastei com alimentação em todo o histórico?', toolbox);
    expect(answer).toContain('Em todo o histórico, você gastou R$ 234,90');
  });

  it('lists the latest entries', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('Quais foram meus últimos lançamentos?', toolbox)).toContain('Seus últimos lançamentos');
  });

  it('says there are no entries yet when asked for the latest entries of an empty account', async () => {
    const { toolbox } = emptyWorld();
    expect(await ask('Quais foram meus últimos lançamentos?', toolbox)).toBe('Ainda não há lançamentos na sua conta.');
  });

  it('summarizes the last 30 days with the top spending category, when there is spending', async () => {
    const { toolbox } = statementWorld();
    const answer = await ask('Faça um resumo', toolbox);
    expect(answer).toContain('Nos últimos 30 dias entraram R$ 5.000,00 e saíram R$ 289,30.');
    expect(answer).toContain('A maior parte dos gastos foi com');
    expect(answer).toContain('Seu saldo agora é de R$ 4.710,70.');
  });

  it('summarizes without the top-category sentence when nothing was spent', async () => {
    const { toolbox } = incomeOnlyWorld();
    const answer = await ask('Faça um resumo', toolbox);
    expect(answer).toBe('Nos últimos 30 dias entraram R$ 5.000,00 e saíram R$ 0,00. Seu saldo agora é de R$ 5.000,00.');
  });
});

describe('MockChatLlmClient in English', () => {
  it('answers the balance in English', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('How much money do I have?', toolbox, 'en')).toBe('Your balance is now R$4,710.70.');
  });

  it('says "you spent" with the singular "1 entry" for one category entry', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('How much did I spend on food?', toolbox, 'en')).toBe(
      'In the last 30 days, you spent R$234.90 on food across 1 entry.',
    );
  });

  it('says "you received" and "from" a named payer', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('How much did I receive from Nuvem?', toolbox, 'en')).toContain(
      'you received R$5,000.00 from Nuvem Tecnologia across 1 entry.',
    );
  });

  it('says "you moved" when a named payer comes with no money-in or money-out word', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('Uber?', toolbox, 'en')).toContain('you moved R$42.40 on Uber across 2 entries.');
  });

  it('answers the largest income as "Your largest income"', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('What was my largest income?', toolbox, 'en')).toContain('Your largest income');
  });

  it('says there are no entries when the largest category has none', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('What was my largest expense on leisure?', toolbox, 'en')).toBe(
      "I couldn't find any entries in the last 30 days.",
    );
  });

  it('suggests another period when a total has no entries', async () => {
    const { toolbox } = statementWorld();
    expect(await ask('How much did I spend on leisure?', toolbox, 'en')).toContain('Try another period, such as "all time".');
  });

  it('says there are no entries yet for an empty account', async () => {
    const { toolbox } = emptyWorld();
    expect(await ask('What were my latest transactions?', toolbox, 'en')).toBe('There are no entries in your account yet.');
  });

  it('summarizes in English with the top spending category', async () => {
    const { toolbox } = statementWorld();
    const answer = await ask('Give me a summary', toolbox, 'en');
    expect(answer).toContain('In the last 30 days, R$5,000.00 came in and R$289.30 went out.');
    expect(answer).toContain('Most of your spending went to food');
    expect(answer).toContain('Your balance is now R$4,710.70.');
  });

  it('summarizes in English without the spending sentence when nothing was spent', async () => {
    const { toolbox } = incomeOnlyWorld();
    const answer = await ask('Give me a summary', toolbox, 'en');
    expect(answer).toBe('In the last 30 days, R$5,000.00 came in and R$0.00 went out. Your balance is now R$5,000.00.');
  });
});
