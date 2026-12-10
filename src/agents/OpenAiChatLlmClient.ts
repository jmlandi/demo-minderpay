/**
 * What it is: client that answers questions about the statement with OpenAI, using the same read-only tools as Claude.
 * Why it exists: the second provider for the statement chat. The history is sent as text only.
 * Used by: RoutedChatLlmClient (when the conversation's provider is OpenAI).
 */
import { withLanguage } from './language.ts';
import { startingWithUser } from './llmInputs.ts';
import type { ChatRequest, IChatLlmClient } from './IChatLlmClient.ts';
import { type OpenAiTransport, runOpenAiToolLoop } from './openAiChat.ts';
import { runStatementTool, STATEMENT_TOOL_DEFINITIONS } from './statementTools.ts';

export class OpenAiChatLlmClient implements IChatLlmClient {
  readonly source = 'llm';

  constructor(
    private readonly transport: OpenAiTransport,
    private readonly model: string,
    private readonly systemPrompt: string,
  ) {}

  /**
   * Sends the history (only the texts of previous messages) + the current question.
   * No account id, name, document, email or phone goes into the message.
   */
  async reply({ question, history, toolbox, locale, recorder, signal }: ChatRequest): Promise<string> {
    return runOpenAiToolLoop({
      transport: this.transport,
      model: this.model,
      system: withLanguage(this.systemPrompt, locale),
      tools: STATEMENT_TOOL_DEFINITIONS,
      messages: [
        ...startingWithUser(history).map((turn) => ({ role: turn.role, content: turn.content })),
        { role: 'user', content: question },
      ],
      runTool: (name, input) => runStatementTool(toolbox, name, input, locale),
      recorder,
      signal,
    });
  }
}
