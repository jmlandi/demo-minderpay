import { describe, expect, it } from 'vitest';
import { AgentTurnRecorder } from '../../../src/analytics/AgentTelemetry.ts';
import {
  OpenAiHttpError,
  OpenAiHttpTransport,
  type OpenAiCompletion,
  type OpenAiTransport,
  runOpenAiToolLoop,
  toOpenAiTools,
} from '../../../src/agents/openAiChat.ts';

/** Returns the scripted completions in order and keeps every request body it receives. */
function scriptedTransport(completions: OpenAiCompletion[]) {
  const bodies: Record<string, unknown>[] = [];
  let index = 0;
  const transport: OpenAiTransport = {
    async createCompletion(body) {
      bodies.push(structuredClone(body));
      return completions[index++] ?? completions[completions.length - 1]!;
    },
  };
  return { transport, bodies };
}

const stopWith = (content: string): OpenAiCompletion => ({
  choices: [{ finish_reason: 'stop', message: { content } }],
});

const toolCallsFor = (name: string, args: object): OpenAiCompletion => ({
  choices: [
    {
      finish_reason: 'tool_calls',
      message: {
        content: null,
        tool_calls: [{ id: 'call-1', type: 'function', function: { name, arguments: JSON.stringify(args) } }],
      },
    },
  ],
});

const tools = [{ name: 'search_transactions', description: 'Searches', input_schema: { type: 'object' } }];
const messages = [{ role: 'user' as const, content: 'quanto gastei com uber?' }];

describe('runOpenAiToolLoop', () => {
  it('runs the tool the model asks for and returns the final text', async () => {
    const { transport, bodies } = scriptedTransport([
      toolCallsFor('search_transactions', { text: 'uber' }),
      stopWith('Você gastou R$ 42,40.'),
    ]);
    const runTool = (name: string, input: unknown) => ({ name, input, total: 'R$ 42,40' });

    const answer = await runOpenAiToolLoop({ transport, model: 'gpt-4.1-mini', system: 'sys', tools, messages, runTool });

    expect(answer).toBe('Você gastou R$ 42,40.');
    const second = bodies[1]!.messages as { role: string; tool_call_id?: string; content: string }[];
    expect(second.at(-1)).toEqual({
      role: 'tool',
      tool_call_id: 'call-1',
      content: JSON.stringify({ name: 'search_transactions', input: { text: 'uber' }, total: 'R$ 42,40' }),
    });
  });

  it('sends the system prompt, the tools in function format, and max_completion_tokens', async () => {
    const { transport, bodies } = scriptedTransport([stopWith('ok')]);
    await runOpenAiToolLoop({ transport, model: 'gpt-4.1-mini', system: 'sys', tools, messages, runTool: () => null });

    expect(bodies[0]).toMatchObject({
      model: 'gpt-4.1-mini',
      max_completion_tokens: 4000,
      messages: [{ role: 'system', content: 'sys' }, messages[0]],
      tools: [{ type: 'function', function: { name: 'search_transactions', description: 'Searches', parameters: { type: 'object' } } }],
    });
  });

  it('sends a failing tool error back to the model as text, without stopping the answer', async () => {
    const { transport, bodies } = scriptedTransport([
      toolCallsFor('search_transactions', { period: 'ano-todo' }),
      stopWith('Não consegui buscar.'),
    ]);
    const runTool = () => {
      throw new Error('period invalid');
    };

    expect(await runOpenAiToolLoop({ transport, model: 'm', system: 's', tools, messages, runTool })).toBe('Não consegui buscar.');
    const last = (bodies[1]!.messages as { role: string; content: string }[]).at(-1)!;
    expect(last).toMatchObject({ role: 'tool', content: 'period invalid' });
  });

  it('an incomplete answer (for example, cut off by length) is an error', async () => {
    const { transport } = scriptedTransport([{ choices: [{ finish_reason: 'length', message: { content: 'par' } }] }]);
    await expect(runOpenAiToolLoop({ transport, model: 'm', system: 's', tools, messages, runTool: () => null })).rejects.toThrow(
      'finish_reason: length',
    );
  });

  it('stops after the tool-round cap', async () => {
    const { transport } = scriptedTransport([toolCallsFor('search_transactions', {})]);
    await expect(
      runOpenAiToolLoop({ transport, model: 'm', system: 's', tools, messages, runTool: () => ({}) }),
    ).rejects.toThrow('exceeded 5 tool rounds');
  });

  it('an empty answer is an error', async () => {
    const { transport } = scriptedTransport([stopWith('   ')]);
    await expect(runOpenAiToolLoop({ transport, model: 'm', system: 's', tools, messages, runTool: () => null })).rejects.toThrow(
      'no text',
    );
  });
});

describe('OpenAiHttpTransport', () => {
  it('posts to Chat Completions with the Bearer key and returns the JSON answer', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify(stopWith('oi')), { status: 200 });
    }) as unknown as typeof fetch;

    const transport = new OpenAiHttpTransport('sk-test', fetchImpl);
    const completion = await transport.createCompletion({ model: 'm' });

    expect(completion.choices[0]?.message.content).toBe('oi');
    expect(calls[0]?.url).toBe('https://api.openai.com/v1/chat/completions');
    expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
  });

  it('a non-2xx answer throws with only the status (the body is not copied into the error)', async () => {
    const fetchImpl = (async () =>
      new Response('{"error":"secret echo"}', { status: 401 })) as unknown as typeof fetch;
    const transport = new OpenAiHttpTransport('sk-test', fetchImpl);

    const error = await transport.createCompletion({ model: 'm' }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OpenAiHttpError);
    expect((error as OpenAiHttpError).status).toBe(401);
    expect((error as Error).message).not.toContain('secret echo');
  });
});

describe('runOpenAiToolLoop recording', () => {
  const withUsage = (completion: OpenAiCompletion, promptTokens: number, completionTokens: number): OpenAiCompletion => ({
    ...completion,
    usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens },
  });

  it('records each OpenAI call (tokens) and each tool call (success)', async () => {
    const { transport } = scriptedTransport([
      withUsage(toolCallsFor('search_transactions', { text: 'uber' }), 412, 37),
      withUsage(stopWith('Você gastou R$ 42,40.'), 500, 20),
    ]);
    const recorder = new AgentTurnRecorder();
    await runOpenAiToolLoop({
      transport,
      model: 'gpt-4.1-mini',
      system: 'sys',
      tools,
      messages,
      runTool: () => ({ total: 'R$ 42,40' }),
      recorder,
    });

    expect(recorder.modelCalls.map((call) => [call.provider, call.model, call.inputTokens, call.outputTokens, call.errorType])).toEqual([
      ['openai', 'gpt-4.1-mini', 412, 37, null],
      ['openai', 'gpt-4.1-mini', 500, 20, null],
    ]);
    expect(recorder.toolCalls).toEqual([expect.objectContaining({ name: 'search_transactions', success: true })]);
  });

  it('records a failed call with its error type, then rethrows', async () => {
    const failing: OpenAiTransport = {
      createCompletion: async () => {
        throw new OpenAiHttpError(429);
      },
    };
    const recorder = new AgentTurnRecorder();
    await expect(
      runOpenAiToolLoop({ transport: failing, model: 'gpt-4.1-mini', system: 'sys', tools, messages, runTool: () => ({}), recorder }),
    ).rejects.toThrow(OpenAiHttpError);

    expect(recorder.modelCalls).toEqual([
      expect.objectContaining({ provider: 'openai', model: 'gpt-4.1-mini', inputTokens: 0, errorType: 'OpenAiHttpError' }),
    ]);
  });

  it('records a failing tool as an unsuccessful tool call and sends the error back', async () => {
    const { transport } = scriptedTransport([
      toolCallsFor('search_transactions', { text: 'uber' }),
      stopWith('Não consegui buscar.'),
    ]);
    const recorder = new AgentTurnRecorder();
    await runOpenAiToolLoop({
      transport,
      model: 'gpt-4.1-mini',
      system: 'sys',
      tools,
      messages,
      runTool: () => {
        throw new Error('falhou');
      },
      recorder,
    });

    expect(recorder.toolCalls).toEqual([expect.objectContaining({ name: 'search_transactions', success: false })]);
  });
});

describe('toOpenAiTools', () => {
  it('maps each tool to the function format and keeps its schema', () => {
    expect(toOpenAiTools([{ name: 'a', input_schema: { type: 'object', properties: {} } }])).toEqual([
      { type: 'function', function: { name: 'a', description: '', parameters: { type: 'object', properties: {} } } },
    ]);
  });
});
