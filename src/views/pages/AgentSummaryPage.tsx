/**
 * What it is: the agent screen — natural language summary + the highlighted numbers.
 * Why it exists: the text helps understanding; the numbers (from the service, not the model)
 *   stay visible alongside for checking. While a question is answered, public/js/agent.js swaps the text for the
 *   hidden skeleton (the elements marked data-agent-*).
 * Used by: AgentWebController.
 */
import type { BalanceSummary } from '../../agents/BalanceSummaryAgent.ts';
import type { SummaryPeriod } from '../../services/BalanceInsightsService.ts';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Chip } from '../components/Chip.tsx';
import { Money } from '../components/Money.tsx';
import { useI18n } from '../useI18n.ts';

/** In running text, "R$" and the number can't end up on different lines: we use a non-breaking space. */
function keepCurrencyTogether(text: string): string {
  return text.replace(/R\$ /g, 'R$\u00a0');
}

const PERIODS: SummaryPeriod[] = ['7d', '30d', 'month'];

export interface AgentSummaryPageProps {
  period: SummaryPeriod;
  question?: string;
  /** null when the summary was not made because the previous one is still running (see `busy`). */
  result: BalanceSummary | null;
}

/** Agent summary + numbers. */
export function AgentSummaryPage({ period, question, result }: AgentSummaryPageProps) {
  const { t } = useI18n();
  const figures = result === null ? null : result.figures;
  return (
    <div class="m-stack">
      <Button href="/statement?tab=chat" variant="ghost" track="summary_back">
        {t.summary.back}
      </Button>
      <h1 class="m-page-title m-display">{t.summary.heading}</h1>
      <div class="m-chip-row" role="group" aria-label={t.summary.periodAria}>
        {PERIODS.map((option) => (
          <Chip tone="lavender" href={`/summary?period=${option}`} active={option === period} track="summary_period" agentLock>
            {t.summary.periods[option]}
          </Chip>
        ))}
      </div>

      {result === null ? (
        <p class="m-notice" role="status">
          {t.chat.busyNotice}
        </p>
      ) : (
        <div data-agent-answer>
          <Card variant="narrative" eyebrow={result.source === 'llm' ? t.summary.eyebrowLlm : t.summary.eyebrowMock}>
            {question ? <p class="m-agent__question">“{question}”</p> : null}
            <p class="m-agent__summary">{keepCurrencyTogether(result.summary)}</p>
          </Card>
        </div>
      )}

      {/* Shown by public/js/agent.js while the answer is on its way. */}
      <div hidden data-agent-pending aria-live="polite" data-slow-text={t.chat.pendingSlow}>
        <Card variant="narrative">
          <div class="m-skeleton" aria-hidden="true">
            <span class="m-skeleton__line"></span>
            <span class="m-skeleton__line"></span>
            <span class="m-skeleton__line"></span>
          </div>
          <p class="m-agent__summary" data-agent-status>
            {t.chat.pendingStatus}
          </p>
        </Card>
      </div>

      {figures === null ? null : (
        <>
        <div class="m-figures">
          <div class="m-figure">
            <span class="m-figure__label">{t.summary.balance}</span>
            <Money cents={figures.balanceCents} size="large" />
          </div>
          <div class="m-figure m-figure--in">
            <span class="m-figure__label">{t.summary.inflow}</span>
            <Money cents={figures.inflowCents} size="large" />
          </div>
          <div class="m-figure m-figure--out">
            <span class="m-figure__label">{t.summary.outflow}</span>
            <Money cents={figures.outflowCents} size="large" />
          </div>
          <div class="m-figure">
            <span class="m-figure__label">{t.summary.vsPrevious}</span>
            <span class="m-figure__value">
              {figures.outflowChangePercent === null
                ? '—'
                : t.summary.outflowChange(`${figures.outflowChangePercent > 0 ? '+' : ''}${figures.outflowChangePercent}`)}
            </span>
          </div>
        </div>

        {figures.topSpendingCategories.length > 0 ? (
          <Card eyebrow={t.summary.whereMoneyWent}>
            <ul class="m-category-list">
              {figures.topSpendingCategories.map((item) => (
                <li class="m-category">
                  <span class="m-category__head">
                    <span>{t.labels.categories[item.category]}</span>
                    <span>
                      <Money cents={item.totalCents} /> · {item.sharePercent}%
                    </span>
                  </span>
                  {/* <meter> draws the bar without inline style: the browser uses the value attribute. */}
                  <meter class="m-category__bar" min={0} max={100} value={item.sharePercent} />
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {figures.pendingCharges.count > 0 ? (
          <p class="m-alert">
            {t.summary.pendingCharges(figures.pendingCharges.count)} <Money cents={figures.pendingCharges.totalCents} />.{' '}
            <a href="/charges" data-track="summary_see_charges">
              {t.summary.seeCharges}
            </a>
          </p>
        ) : null}
        </>
      )}

      <form class="m-form" method="get" action="/summary" data-agent-form="">
        <input type="hidden" name="period" value={period} />
        <div class="m-field">
          <label class="m-field__label" for="field-question">
            {t.summary.askLabel}
          </label>
          <input
            class="m-field__input"
            id="field-question"
            name="question"
            maxlength={280}
            placeholder={t.summary.askPlaceholder}
            value={question}
            aria-describedby="summary-data-notice"
          />
          <p class="m-chat__notice" id="summary-data-notice">
            {t.chat.dataNotice}
          </p>
        </div>
        <Button variant="primary" block track="summary_ask" busyLabel={t.chat.thinking}>
          {t.summary.ask}
        </Button>
      </form>
    </div>
  );
}
