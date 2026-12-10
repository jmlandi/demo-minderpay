/**
 * What it is: web controller of the agent summary screen.
 * Why it exists: calls the agent with the SESSION's account (never from a parameter or the model) and renders.
 *   The summary comes out in the language chosen on screen.
 * Used by: routes/web.routes.ts.
 */
import type { Context } from 'hono';
import type { BalanceSummaryAgent } from '../../agents/BalanceSummaryAgent.ts';
import { i18nOf } from '../../middlewares/locale.ts';
import type { WebEnv } from '../../middlewares/session.ts';
import type { SummaryPeriod } from '../../services/BalanceInsightsService.ts';
import { AgentSummaryPage } from '../../views/pages/AgentSummaryPage.tsx';

export class AgentWebController {
  constructor(private readonly agent: BalanceSummaryAgent) {}

  /** GET /summary?period=7d|30d|month&question= */
  async show(c: Context<WebEnv>, period: SummaryPeriod, question?: string) {
    const { locale, t } = i18nOf(c);
    const result = await this.agent.summarize({ accountId: c.get('session').account.id, period, question, locale });
    return c.render(<AgentSummaryPage period={period} question={question} result={result} />, {
      title: t.summary.title,
      nav: 'statement', // the summary is a shortcut inside the Statement conversation
      signedIn: true,
    });
  }
}
