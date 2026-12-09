/**
 * What it is: "fake LLM" — builds the summary from a template, with the same numbers from the service.
 * Why it exists: the app works without an API key (default with AGENT_MODE=mock) and this client is the
 *   automatic backup when Claude fails or is slow. It has one template per language (Portuguese and English).
 * Used by: BalanceSummaryAgent (directly or as fallback).
 */
import { createI18n } from '../i18n/index.ts';
import type { Locale } from '../i18n/locales.ts';
import type { BalanceInsights, SummaryPeriod } from '../services/BalanceInsightsService.ts';
import type { ILlmClient, SummaryRequest } from './ILlmClient.ts';

/** From what % increase in outflows an alert is worth it. */
const SPENDING_ALERT_PERCENT = 20;

/** The summary sentences in each language (amounts and categories already arrive formatted). */
interface SummaryTemplates {
  periods: Record<SummaryPeriod, string>;
  balance: (amount: string) => string;
  flows: (period: string, inflow: string, outflow: string) => string;
  noSpending: string;
  mostWentTo: (main: string, others: string[]) => string;
  pendingCharges: (count: number, total: string) => string;
  spendingUp: (percent: number) => string;
  moreOutThanIn: string;
  nothingUnusual: string;
}

const TEMPLATES: Record<Locale, SummaryTemplates> = {
  'pt-BR': {
    periods: { '7d': 'Nos últimos 7 dias', '30d': 'Nos últimos 30 dias', month: 'Neste mês' },
    balance: (amount) => `Seu saldo agora é de ${amount}.`,
    flows: (period, inflow, outflow) => `${period} entraram ${inflow} e saíram ${outflow}.`,
    noSpending: 'Não houve gastos no período.',
    mostWentTo: (main, others) =>
      others.length > 0 ? `A maior parte foi para ${main}, seguida de ${others.join(' e ')}.` : `A maior parte foi para ${main}.`,
    pendingCharges: (count, total) =>
      `Atenção: você tem ${count} ${count === 1 ? 'cobrança pendente' : 'cobranças pendentes'}, somando ${total}.`,
    spendingUp: (percent) => `Atenção: seus gastos subiram ${percent}% em relação ao período anterior.`,
    moreOutThanIn: 'Atenção: saiu mais dinheiro do que entrou no período.',
    nothingUnusual: 'Nada fora do comum no período.',
  },
  en: {
    periods: { '7d': 'In the last 7 days,', '30d': 'In the last 30 days,', month: 'This month,' },
    balance: (amount) => `Your balance is now ${amount}.`,
    flows: (period, inflow, outflow) => `${period} ${inflow} came in and ${outflow} went out.`,
    noSpending: 'There was no spending in the period.',
    mostWentTo: (main, others) =>
      others.length > 0 ? `Most of it went to ${main}, followed by ${others.join(' and ')}.` : `Most of it went to ${main}.`,
    pendingCharges: (count, total) =>
      `Heads up: you have ${count} ${count === 1 ? 'pending charge' : 'pending charges'}, totaling ${total}.`,
    spendingUp: (percent) => `Heads up: your spending rose ${percent}% compared with the previous period.`,
    moreOutThanIn: 'Heads up: more money went out than came in during the period.',
    nothingUnusual: 'Nothing out of the ordinary in the period.',
  },
};

export class MockLlmClient implements ILlmClient {
  readonly source = 'mock';

  /** Four sentences: how much I have, what came in/went out, where it went, what deserves attention. */
  async summarize({ period, insights, locale }: SummaryRequest): Promise<string> {
    const text = TEMPLATES[locale];
    const { fmt } = createI18n(locale);
    return [
      text.balance(fmt.money(insights.balanceCents)),
      text.flows(text.periods[period], fmt.money(insights.inflowCents), fmt.money(insights.outflowCents)),
      whereMoneyWent(insights, locale),
      attentionPoint(insights, locale),
    ].join(' ');
  }
}

function whereMoneyWent(insights: BalanceInsights, locale: Locale): string {
  const { t } = createI18n(locale);
  const [first, ...others] = insights.topSpendingCategories;
  if (!first) return TEMPLATES[locale].noSpending;
  const main = `${t.labels.categories[first.category]} (${first.sharePercent}%)`;
  const rest = others.map((item) => t.labels.categories[item.category].toLowerCase());
  return TEMPLATES[locale].mostWentTo(main, rest);
}

/** Picks ONE point of attention, in the priority order below. */
function attentionPoint(insights: BalanceInsights, locale: Locale): string {
  const text = TEMPLATES[locale];
  const { pendingCharges, outflowChangePercent } = insights;
  if (pendingCharges.count > 0) {
    return text.pendingCharges(pendingCharges.count, createI18n(locale).fmt.money(pendingCharges.totalCents));
  }
  if (outflowChangePercent !== null && outflowChangePercent >= SPENDING_ALERT_PERCENT) {
    return text.spendingUp(outflowChangePercent);
  }
  if (insights.outflowCents > insights.inflowCents) return text.moreOutThanIn;
  return text.nothingUnusual;
}
