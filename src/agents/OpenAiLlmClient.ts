/**
 * What it is: client that asks OpenAI for the balance SUMMARY, with the same read-only tools as Claude.
 * Why it exists: the second provider for the summary. Numbers come from the tools; the text comes from the model.
 * Used by: RoutedLlmClient (when the provider for the call is OpenAI).
 */
import { withLanguage } from './language.ts';
import { buildSummaryUserMessage, loadSystemPrompt } from './llmInputs.ts';
import type { ILlmClient, SummaryRequest } from './ILlmClient.ts';
import { type OpenAiTransport, runOpenAiToolLoop } from './openAiChat.ts';
import { runTool, TOOL_DEFINITIONS } from './tools.ts';

export class OpenAiLlmClient implements ILlmClient {
  readonly source = 'llm';

  constructor(
    private readonly transport: OpenAiTransport,
    private readonly model: string,
    private readonly systemPrompt: string = loadSystemPrompt(),
  ) {}

  /** Asks for the summary. Errors bubble up so the agent falls back to the mock. */
  async summarize({ period, question, toolbox, locale, recorder, signal }: SummaryRequest): Promise<string> {
    return runOpenAiToolLoop({
      transport: this.transport,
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
