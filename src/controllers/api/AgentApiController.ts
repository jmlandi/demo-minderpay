/**
 * What it is: API controller of the balance summary agent.
 * Why it exists: translates HTTP ⇄ BalanceSummaryAgent. The response carries `summary` (text) and
 *   `figures` (numbers calculated by the service, never by the model).
 * Used by: routes/api.routes.ts.
 */
import type { Context } from 'hono';
import type { BalanceSummaryAgent } from '../../agents/BalanceSummaryAgent.ts';
import type { StatementChatAgent } from '../../agents/StatementChatAgent.ts';
import type { BalanceSummaryBody, StatementChatBody } from '../../validators/agent.validators.ts';
import { sendData } from './responses.ts';

export class AgentApiController {
  constructor(
    private readonly agent: BalanceSummaryAgent,
    private readonly chat: StatementChatAgent,
  ) {}

  /** POST /agent/balance-summary */
  async balanceSummary(c: Context, body: BalanceSummaryBody) {
    return sendData(c, await this.agent.summarize(body));
  }

  /** POST /agent/statement-chat — asks the statement agent; returns the answer and the current conversation. */
  async statementChat(c: Context, body: StatementChatBody) {
    const reply = await this.chat.ask(body.accountId, body.question);
    return sendData(c, { reply, conversation: this.chat.conversation(body.accountId) });
  }
}
