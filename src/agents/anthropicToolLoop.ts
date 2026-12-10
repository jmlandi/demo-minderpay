/**
 * What it is: the "tool use loop" with Claude, shared by both agents (summary and statement).
 * Why it exists: while the model asks for tools, we run them and send back the results;
 *   when it finishes, we return the text. It lives in one place so both agents get the same guardrails:
 *   round cap, refusal/truncation become errors (and the agent falls back to the mock), unknown tool becomes an error
 *   for the model (without breaking the loop).
 *   When a recorder is given, each model call (tokens, latency, error type) and each tool call is noted in it.
 *   Docs: https://docs.claude.com/en/docs/agents-and-tools/tool-use/overview
 * Used by: AnthropicLlmClient (summary) and AnthropicChatLlmClient (statement).
 */
import type Anthropic from '@anthropic-ai/sdk';
import { type AgentTurnRecorder, elapsedMs, errorTypeOf } from '../analytics/AgentTelemetry.ts';

/** Cap on back-and-forth tool rounds; normal answers use 1 to 3. */
const MAX_TOOL_ROUNDS = 5;
/** Room for the model's internal reasoning + the short answer. */
const MAX_TOKENS = 4000;

export interface ToolLoopRequest {
  client: Anthropic;
  model: string;
  system: string;
  tools: Anthropic.Tool[];
  /** History + current question (the loop appends the tool rounds). */
  messages: Anthropic.MessageParam[];
  /** Runs a tool by name. May throw: it becomes `is_error` for the model. */
  runTool: (name: string, input: unknown) => unknown;
  /** Optional: notes each model and tool call for telemetry. */
  recorder?: AgentTurnRecorder;
  /** Optional: cancels the call in progress and stops new rounds. */
  signal?: AbortSignal;
}

/** Talks to Claude until it finishes the text and returns that text. */
export async function runToolLoop(request: ToolLoopRequest): Promise<string> {
  const messages = [...request.messages];
  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    request.signal?.throwIfAborted();
    const response = await createMessage(request, messages);

    if (response.stop_reason !== 'tool_use') return finalText(response);

    // We send back the model's whole response (including reasoning blocks) before the results.
    messages.push({ role: 'assistant', content: response.content });
    messages.push({ role: 'user', content: executeToolCalls(response, request.runTool, request.recorder) });
  }
  throw new Error(`The model exceeded ${MAX_TOOL_ROUNDS} tool rounds.`);
}

/** One call to Claude; noted in the recorder whether it worked or not. */
async function createMessage(
  request: ToolLoopRequest,
  messages: Anthropic.MessageParam[],
): Promise<Anthropic.Message> {
  const started = performance.now();
  try {
    const response = await request.client.messages.create(
      {
        model: request.model,
        max_tokens: MAX_TOKENS,
        system: request.system,
        tools: request.tools,
        // Short answers don't need long reasoning: low effort = faster and cheaper.
        output_config: { effort: 'low' },
        messages,
      },
      { signal: request.signal },
    );
    request.recorder?.recordModelCall({
      provider: 'anthropic',
      model: request.model,
      latencyMs: elapsedMs(started),
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      errorType: null,
    });
    return response;
  } catch (error) {
    request.recorder?.recordModelCall({
      provider: 'anthropic',
      model: request.model,
      latencyMs: elapsedMs(started),
      inputTokens: 0,
      outputTokens: 0,
      errorType: request.signal?.aborted ? 'timeout' : errorTypeOf(error),
    });
    throw error;
  }
}

/** Runs all requested tools and returns the results in a single message. */
function executeToolCalls(
  response: Anthropic.Message,
  runTool: ToolLoopRequest['runTool'],
  recorder: AgentTurnRecorder | undefined,
): Anthropic.ToolResultBlockParam[] {
  const calls = response.content.filter((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use');
  return calls.map((call) => {
    const started = performance.now();
    try {
      const output = runTool(call.name, call.input);
      const content = JSON.stringify(output);
      recorder?.recordToolCall({ name: call.name, latencyMs: elapsedMs(started), success: true, input: call.input, output });
      return { type: 'tool_result', tool_use_id: call.id, content };
    } catch (error) {
      recorder?.recordToolCall({ name: call.name, latencyMs: elapsedMs(started), success: false, input: call.input });
      const message = error instanceof Error ? error.message : 'unknown error';
      return { type: 'tool_result', tool_use_id: call.id, content: message, is_error: true };
    }
  });
}

/** Joins the text blocks of the final response; refusal or truncation by limit become errors. */
function finalText(response: Anthropic.Message): string {
  if (response.stop_reason !== 'end_turn') {
    throw new Error(`Incomplete model response (stop_reason: ${response.stop_reason}).`);
  }
  const text = response.content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join(' ')
    .trim();
  if (!text) throw new Error('The model returned no text.');
  return text;
}
