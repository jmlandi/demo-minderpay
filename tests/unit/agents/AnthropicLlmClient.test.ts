/**
 * What it is: tests of AnthropicLlmClient's tool use loop, with a FAKE Anthropic client
 *   (no network calls, no API key needed).
 * Why it exists: prove the guardrails — accountId out of the model's reach, no personal data
 *   in the request, numbers coming from the tools, refusal becomes an error (and the agent falls back to the mock).
 */
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { AnthropicLlmClient } from '../../../src/agents/AnthropicLlmClient.ts';
import { createToolbox } from '../../../src/agents/tools.ts';
import { Money } from '../../../src/domain/value-objects/Money.ts';
import { createFakeWorld } from '../../fakes/fakeWorld.ts';

type ScriptedResponse = Pick<Anthropic.Message, 'content' | 'stop_reason'>;

/** Fake client: returns the responses in order and keeps a copy of each request. */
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
  world.services.ledger.deposit(world.personAccount.id, Money.fromCents(98_765), 'Salário', 'deposit-key-1');
  const insights = world.services.insights.insights(world.personAccount.id, '7d');
  const toolbox = createToolbox(world.services.insights, world.personAccount.id);
  return { ...world, request: { period: '7d' as const, insights, toolbox, locale: 'pt-BR' as const } };
}

describe('AnthropicLlmClient', () => {
  it('runs the requested tools and returns the final text', async () => {
    const { request } = setup();
    const { client, requests } = fakeAnthropic([
      { stop_reason: 'tool_use', content: [toolUse('t1', 'get_balance', {}), toolUse('t2', 'get_period_summary', { period: '7d' })] },
      { stop_reason: 'end_turn', content: [text('Seu saldo é de R$ 987,65.')] },
    ]);
    const llm = new AnthropicLlmClient(client, 'claude-haiku-5-5', 'system prompt');

    expect(await llm.summarize(request)).toBe('Seu saldo é de R$ 987,65.');

    // Both results come back in a single message, with the values calculated by the service.
    const toolResults = requests[1]?.messages.at(-1)?.content as Anthropic.ToolResultBlockParam[];
    expect(toolResults.map((result) => result.tool_use_id)).toEqual(['t1', 't2']);
    expect(String(toolResults[0]?.content)).toContain('R$ 987,65');
  });

  it("doesn't send accountId, document, email, phone or customer name to the model", async () => {
    const { request, person, personAccount } = setup();
    const { client, requests } = fakeAnthropic([
      { stop_reason: 'tool_use', content: [toolUse('t1', 'get_period_summary', { period: '7d' })] },
      { stop_reason: 'end_turn', content: [text('Ok.')] },
    ]);
    await new AnthropicLlmClient(client, 'model', 'system').summarize({ ...request, question: 'Como estou?' });

    const everythingSent = JSON.stringify(requests);
    for (const secret of [personAccount.id, person.document.value, person.email, person.phone, person.name]) {
      expect(everythingSent).not.toContain(secret);
    }
    // No tool accepts accountId as an argument.
    const toolSchemas = JSON.stringify(requests[0]?.tools);
    expect(toolSchemas).not.toContain('accountId');
  });

  it('an unknown tool goes back to the model as an error, without breaking the loop', async () => {
    const { request } = setup();
    const { client, requests } = fakeAnthropic([
      { stop_reason: 'tool_use', content: [toolUse('t1', 'transfer_money', { amount: 1 })] },
      { stop_reason: 'end_turn', content: [text('Não posso fazer isso.')] },
    ]);
    await new AnthropicLlmClient(client, 'model', 'system').summarize(request);
    const [result] = requests[1]?.messages.at(-1)?.content as Anthropic.ToolResultBlockParam[];
    expect(result).toMatchObject({ is_error: true });
  });

  it('refusal or too many rounds become an error (the agent then uses the mock)', async () => {
    const { request } = setup();
    const refusal = fakeAnthropic([{ stop_reason: 'refusal', content: [] }]);
    await expect(new AnthropicLlmClient(refusal.client, 'model', 'system').summarize(request)).rejects.toThrow();

    const looping = fakeAnthropic(
      Array.from({ length: 6 }, () => ({ stop_reason: 'tool_use' as const, content: [toolUse('t', 'get_balance', {})] })),
    );
    await expect(new AnthropicLlmClient(looping.client, 'model', 'system').summarize(request)).rejects.toThrow(/tool rounds/);
  });
});
