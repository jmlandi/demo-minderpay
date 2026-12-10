/**
 * What it is: client that answers questions about the statement using Claude with tool use.
 * Why it exists: the model understands free-form questions ("did I spend more on groceries or restaurants?")
 *   and fetches the numbers from the read-only tools. The loop lives in anthropicToolLoop.ts.
 * Used by: StatementChatAgent (when AGENT_MODE=llm and there is an ANTHROPIC_API_KEY).
 */
import type Anthropic from '@anthropic-ai/sdk';
import { runToolLoop } from './anthropicToolLoop.ts';
import { withLanguage } from './language.ts';
import type { ChatRequest, ChatTurn, IChatLlmClient } from './IChatLlmClient.ts';
import { runStatementTool, STATEMENT_TOOL_DEFINITIONS } from './statementTools.ts';

export class AnthropicChatLlmClient implements IChatLlmClient {
  readonly source = 'llm';

  constructor(
    private readonly client: Anthropic,
    private readonly model: string,
    private readonly systemPrompt: string,
  ) {}

  /**
   * Sends the history (only the texts of previous messages) + the current question.
   * No account id, name, document, email or phone goes into the message.
   */
  async reply({ question, history, toolbox, locale, recorder }: ChatRequest): Promise<string> {
    return runToolLoop({
      client: this.client,
      model: this.model,
      system: withLanguage(this.systemPrompt, locale),
      tools: STATEMENT_TOOL_DEFINITIONS,
      messages: [...toMessages(history), { role: 'user', content: question }],
      runTool: (name, input) => runStatementTool(toolbox, name, input, locale),
      recorder,
    });
  }
}

/** The API requires the conversation to start with the user: we drop "loose" answers at the beginning. */
function toMessages(history: ChatTurn[]): Anthropic.MessageParam[] {
  const firstUser = history.findIndex((turn) => turn.role === 'user');
  if (firstUser === -1) return [];
  return history.slice(firstUser).map((turn) => ({ role: turn.role, content: turn.content }));
}
