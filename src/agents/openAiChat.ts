/**
 * What it is: the OpenAI side of the tool-use loop, over the Chat Completions HTTP API (fetch, no SDK).
 * Why it exists: same guardrails as the Claude loop (round cap, incomplete answers are errors, a failing tool goes
 *   back to the model as text), so the agents behave alike with either provider. No new dependency is needed.
 *   Docs: https://platform.openai.com/docs/api-reference/chat/create
 * Used by: OpenAiLlmClient (summary) and OpenAiChatLlmClient (statement).
 */
import { type AgentTurnRecorder, elapsedMs, errorTypeOf } from '../analytics/AgentTelemetry.ts';

const ENDPOINT = 'https://api.openai.com/v1/chat/completions';
/** Deadline of each HTTP call (the agent has its own total deadline). */
const REQUEST_TIMEOUT_MS = 15_000;
/** Cap on back-and-forth tool rounds; normal answers use 1 to 3. */
const MAX_TOOL_ROUNDS = 5;
/** Room for the model's internal reasoning + the short answer. */
const MAX_COMPLETION_TOKENS = 4000;

export interface ToolDefinition {
  name: string;
  description?: string;
  input_schema: object;
}

export interface OpenAiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type OpenAiMessage =
  | { role: 'system' | 'user' | 'assistant'; content: string | null; tool_calls?: OpenAiToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface OpenAiCompletion {
  choices: { finish_reason: string | null; message: { content: string | null; tool_calls?: OpenAiToolCall[] } }[];
  usage?: { prompt_tokens: number; completion_tokens: number };
}

/** Sends one chat completion request. Injected so the tests fake the network. */
export interface OpenAiTransport {
  createCompletion(body: Record<string, unknown>, signal?: AbortSignal): Promise<OpenAiCompletion>;
}

/** Thrown for a non-2xx answer. Only the status is kept: the body could echo request data. */
export class OpenAiHttpError extends Error {
  constructor(readonly status: number) {
    super(`OpenAI responded with HTTP ${status}.`);
    this.name = 'OpenAiHttpError';
  }
}

/** The real transport: one POST to the Chat Completions endpoint with a Bearer key. */
export class OpenAiHttpTransport implements OpenAiTransport {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async createCompletion(body: Record<string, unknown>, signal?: AbortSignal): Promise<OpenAiCompletion> {
    const requestDeadline = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const response = await this.fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      // Whichever comes first: this request's deadline or the agent giving up on the whole turn.
      signal: signal ? AbortSignal.any([signal, requestDeadline]) : requestDeadline,
    });
    if (!response.ok) throw new OpenAiHttpError(response.status);
    return (await response.json()) as OpenAiCompletion;
  }
}

/** Same tool definitions as Claude's, in OpenAI's function format (the schema is reused as is). */
export function toOpenAiTools(tools: readonly ToolDefinition[]) {
  return tools.map((tool) => ({
    type: 'function' as const,
    function: { name: tool.name, description: tool.description ?? '', parameters: tool.input_schema },
  }));
}

export interface OpenAiToolLoopRequest {
  transport: OpenAiTransport;
  model: string;
  system: string;
  tools: readonly ToolDefinition[];
  /** History + current question (text only). The loop appends the tool rounds. */
  messages: { role: 'user' | 'assistant'; content: string }[];
  /** Runs a tool by name. May throw: the error text goes back to the model. */
  runTool: (name: string, input: unknown) => unknown;
  /** Optional: notes each model and tool call for telemetry. */
  recorder?: AgentTurnRecorder;
  /** Optional: cancels the call in progress and stops new rounds. */
  signal?: AbortSignal;
}

/** Talks to OpenAI until it finishes the text, and returns that text. */
export async function runOpenAiToolLoop(request: OpenAiToolLoopRequest): Promise<string> {
  const messages: OpenAiMessage[] = [{ role: 'system', content: request.system }, ...request.messages];
  const tools = toOpenAiTools(request.tools);

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    request.signal?.throwIfAborted();
    const completion = await createCompletion(request, messages, tools);
    const choice = completion.choices[0];
    if (!choice) throw new Error('OpenAI returned no choices.');
    const { message, finish_reason: finishReason } = choice;

    if (finishReason === 'tool_calls' && message.tool_calls && message.tool_calls.length > 0) {
      messages.push({ role: 'assistant', content: message.content, tool_calls: message.tool_calls });
      for (const call of message.tool_calls) {
        messages.push(runCall(call, request));
      }
      continue;
    }

    if (finishReason !== 'stop') {
      throw new Error(`Incomplete model response (finish_reason: ${finishReason}).`);
    }
    const text = (message.content ?? '').trim();
    if (!text) throw new Error('The model returned no text.');
    return text;
  }
  throw new Error(`The model exceeded ${MAX_TOOL_ROUNDS} tool rounds.`);
}

/** One call to OpenAI; noted in the recorder whether it worked or not. */
async function createCompletion(
  request: OpenAiToolLoopRequest,
  messages: OpenAiMessage[],
  tools: ReturnType<typeof toOpenAiTools>,
): Promise<OpenAiCompletion> {
  const started = performance.now();
  try {
    const completion = await request.transport.createCompletion(
      { model: request.model, messages, tools, max_completion_tokens: MAX_COMPLETION_TOKENS },
      request.signal,
    );
    request.recorder?.recordModelCall({
      provider: 'openai',
      model: request.model,
      latencyMs: elapsedMs(started),
      inputTokens: completion.usage?.prompt_tokens ?? 0,
      outputTokens: completion.usage?.completion_tokens ?? 0,
      errorType: null,
    });
    return completion;
  } catch (error) {
    request.recorder?.recordModelCall({
      provider: 'openai',
      model: request.model,
      latencyMs: elapsedMs(started),
      inputTokens: 0,
      outputTokens: 0,
      errorType: request.signal?.aborted ? 'timeout' : errorTypeOf(error),
    });
    throw error;
  }
}

/** Runs one requested tool and returns its result as a tool message. Failures are sent back as text. */
function runCall(call: OpenAiToolCall, request: OpenAiToolLoopRequest): OpenAiMessage {
  const started = performance.now();
  const name = call.function.name;
  // Stays undefined when the model sent arguments that are not JSON.
  let input: unknown;
  try {
    input = JSON.parse(call.function.arguments || '{}');
    const output = request.runTool(name, input);
    const content = JSON.stringify(output);
    request.recorder?.recordToolCall({ name, latencyMs: elapsedMs(started), success: true, input, output });
    return { role: 'tool', tool_call_id: call.id, content };
  } catch (error) {
    request.recorder?.recordToolCall({ name, latencyMs: elapsedMs(started), success: false, input });
    return {
      role: 'tool',
      tool_call_id: call.id,
      content: error instanceof Error ? error.message : 'unknown error',
    };
  }
}
