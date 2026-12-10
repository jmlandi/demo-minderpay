/**
 * What it is: client that asks Claude for the balance SUMMARY, using tool use (read-only tools).
 * Why it exists: the model writes natural text, but fetches the numbers by calling the tools.
 *   The tool loop itself lives in anthropicToolLoop.ts (shared with the statement agent).
 * Used by: RoutedLlmClient (when the provider for the call is Anthropic).
 */
import type Anthropic from '@anthropic-ai/sdk';
import { runToolLoop } from './anthropicToolLoop.ts';
import { buildSummaryUserMessage } from './llmInputs.ts';
import { withLanguage } from './language.ts';
import type { ILlmClient, SummaryRequest } from './ILlmClient.ts';
import { runTool, TOOL_DEFINITIONS } from './tools.ts';

export class AnthropicLlmClient implements ILlmClient {
  readonly source = 'llm';

  constructor(
    private readonly client: Anthropic,
    private readonly model: string,
    private readonly systemPrompt: string,
  ) {}

  /** Asks for the summary. Errors (network, refusal, too many rounds) bubble up so the agent falls back to the mock. */
  async summarize({ period, question, toolbox, locale, recorder, signal }: SummaryRequest): Promise<string> {
    return runToolLoop({
      client: this.client,
      model: this.model,
      system: withLanguage(this.systemPrompt, locale),
      tools: TOOL_DEFINITIONS,
      messages: [{ role: 'user', content: buildSummaryUserMessage(period, question) }],
      runTool: (name, input) => runTool(toolbox, name, input),
      recorder,
      signal,
    });
  }
}
