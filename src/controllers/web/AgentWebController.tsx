/**
 * What it is: web controller of the agent summary screen.
 * Why it exists: calls the agent with the SESSION's account (never from a parameter or the model) and renders.
 *   The summary comes out in the language chosen on screen. One summary per account at a time (AgentRunGuard).
 * Used by: routes/web.routes.ts.
 */
import type { Context } from 'hono';
import type { AgentRunGuard } from '../../agents/AgentRunGuard.ts';
import type { BalanceSummaryAgent } from '../../agents/BalanceSummaryAgent.ts';
import { i18nOf } from '../../middlewares/locale.ts';
import type { WebEnv } from '../../middlewares/session.ts';
import type { SummaryPeriod } from '../../services/BalanceInsightsService.ts';
import { AgentSummaryPage } from '../../views/pages/AgentSummaryPage.tsx';

export class AgentWebController {
  constructor(
    private readonly agent: BalanceSummaryAgent,
    private readonly runs: AgentRunGuard,
  ) {}

  /** GET /summary?period=7d|30d|month&question= */
  async show(c: Context<WebEnv>, period: SummaryPeriod, question?: string) {
    const { locale, t } = i18nOf(c);
    const accountId = c.get('session').account.id;
    // Every summary calls the model, so one per account at a time; a refused one shows a notice and calls nothing.
    const outcome = await this.runs.tryRun(`summary:${accountId}`, () =>
      this.agent.summarize({ accountId, period, question, locale }),
    );
    const props = outcome.ran ? { result: outcome.value } : { result: null };
    return c.render(<AgentSummaryPage period={period} question={question} {...props} />, {
      title: t.summary.title,
      nav: 'statement', // the summary is a shortcut inside the Statement conversation
      signedIn: true,
    });
  }
}
