/**
 * What it is: tests of AnthropicChatLlmClient with a FAKE Anthropic client (no network, no API key).
 * Why it exists: prove that the search runs in the service (correct numbers), that invalid arguments
 *   go back to the model as an error, and that no personal data or account id is sent.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { AnthropicChatLlmClient } from '../../../src/agents/AnthropicChatLlmClient.ts';
import { createStatementToolbox } from '../../../src/agents/statementTools.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

type ScriptedResponse = Pick<Anthropic.Message, 'content' | 'stop_reason'>;

function fakeAnthropic(responses: ScriptedResponse[]) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client = {
    messages: {
      create: async (params: Anthropic.MessageCreateParamsNonStreaming) => {
        requests.push(structuredClone(params));
        const next = responses.shift();
        if (!next) throw new Error('Sem mais respostas roteirizadas');
        return { id: 'msg', type: 'message', role: 'assistant', model: 'fake', stop_sequence: null, usage: {}, ...next };
      },
    },
  } as unknown as Anthropic;
  return { client, requests };
}

const toolUse = (id: string, name: string, input: object) =>
  ({ type: 'tool_use', id, name, input }) as unknown as Anthropic.ContentBlock;
const text = (value: string) => ({ type: 'text', text: value, citations: null }) as unknown as Anthropic.ContentBlock;

function setup() {
  const world = createFakeWorld();
  for (const cents of [2_350, 1_890]) {
    world.services.ledger.deposit(world.personAccount.id, Money.fromCents(10_000), 'Depósito', `deposit-${cents}`);
    world.services.ledger.record({
      accountId: world.personAccount.id,
      type: 'CARD_PURCHASE',
      direction: 'DEBIT',
      amount: Money.fromCents(cents),
      category: 'TRANSPORT',
      description: 'Compra no débito',
      counterpartyName: 'Uber',
    });
  }
  const toolbox = createStatementToolbox(world.services.insights, world.personAccount.id);
  return { ...world, toolbox };
}

const resultsOf = (request: Anthropic.MessageCreateParamsNonStreaming | undefined) =>
  request?.messages.at(-1)?.content as Anthropic.ToolResultBlockParam[];

describe('AnthropicChatLlmClient', () => {
  it('search_transactions returns count and total calculated by the service', async () => {
    const { toolbox } = setup();
    const { client, requests } = fakeAnthropic([
      { stop_reason: 'tool_use', content: [toolUse('t1', 'search_transactions', { text: 'uber', direction: 'DEBIT' })] },
      { stop_reason: 'end_turn', content: [text('Você gastou R$ 42,40 com Uber.')] },
    ]);
    const llm = new AnthropicChatLlmClient(client, 'claude-haiku-5-5', 'system');
    expect(await llm.reply({ conversationId: 'c1', question: 'quanto gastei com uber?', history: [], toolbox, locale: 'pt-BR' })).toBe('Você gastou R$ 42,40 com Uber.');

    const result = JSON.parse(String(resultsOf(requests[1])[0]?.content));
    expect(result).toMatchObject({ count: 2, total: 'R$ 42,40' });
  });

  it('an invalid argument from the model goes back as an error (is_error), without breaking the conversation', async () => {
    const { toolbox } = setup();
    const { client, requests } = fakeAnthropic([
      { stop_reason: 'tool_use', content: [toolUse('t1', 'search_transactions', { period: 'ano-todo', limit: 999 })] },
      { stop_reason: 'end_turn', content: [text('Não consegui buscar.')] },
    ]);
    await new AnthropicChatLlmClient(client, 'model', 'system').reply({ conversationId: 'c1', question: 'x', history: [], toolbox, locale: 'pt-BR' });
    expect(resultsOf(requests[1])[0]).toMatchObject({ is_error: true });
  });

  it('sends the history (starting with the user) and no personal data or account id', async () => {
    const { toolbox, person, personAccount } = setup();
    const { client, requests } = fakeAnthropic([{ stop_reason: 'end_turn', content: [text('Ok.')] }]);
    await new AnthropicChatLlmClient(client, 'model', 'system').reply({
      conversationId: 'c1',
      question: 'e na semana?',
      history: [
        { role: 'assistant', content: 'resposta solta que não pode abrir a conversa' },
        { role: 'user', content: 'quanto gastei?' },
        { role: 'assistant', content: 'R$ 42,40.' },
      ],
      toolbox,
      locale: 'pt-BR',
    });
    expect(requests[0]?.messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user']);
    const sent = JSON.stringify(requests);
    for (const secret of [personAccount.id, person.document.value, person.email, person.phone]) {
      expect(sent).not.toContain(secret);
    }
    expect(JSON.stringify(requests[0]?.tools)).not.toContain('accountId');
  });
});

describe('AnthropicChatLlmClient in English', () => {
  it('asks for the answer in English in the system prompt and delivers the amounts already as "R$42.40"', async () => {
    const { toolbox } = setup();
    const { client, requests } = fakeAnthropic([
      { stop_reason: 'tool_use', content: [toolUse('t1', 'search_transactions', { text: 'uber', direction: 'DEBIT' })] },
      { stop_reason: 'end_turn', content: [text('You spent R$42.40 on Uber.')] },
    ]);
    await new AnthropicChatLlmClient(client, 'model', 'system').reply({ conversationId: 'c1', question: 'uber?', history: [], toolbox, locale: 'en' });

    expect(String(requests[0]?.system)).toContain('Response language: English');
    expect(JSON.parse(String(resultsOf(requests[1])[0]?.content))).toMatchObject({ count: 2, total: 'R$42.40' });
  });
});
