/**
 * What it is: tests of MockLlmClient, the template summary used when there is no LLM (or when it fails).
 * Why it exists: the mock is the backup the user sees most often, so each sentence rule (who got the money,
 *   which single point of attention to show, singular and plural, both languages) is checked on its own.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { MockLlmClient } from '../../../src/agents/MockLlmClient.ts';
import type { BalanceInsights } from '../../../src/services/BalanceInsightsService.ts';
import type { SummaryRequest } from '../../../src/agents/ILlmClient.ts';

/** Insights for a quiet period: nothing spent, nothing pending, money in and out equal. Override what each test needs. */
function insightsWith(overrides: Partial<BalanceInsights> = {}): BalanceInsights {
  return {
    accountId: 'acct-1',
    period: '7d',
    range: { from: '2026-12-03', to: '2026-12-10' },
    balanceCents: 100_000,
    inflowCents: 50_000,
    outflowCents: 50_000,
    netCents: 0,
    transactionCount: 2,
    previousPeriod: { range: { from: '2026-11-26', to: '2026-12-02' }, inflowCents: 0, outflowCents: 0 },
    outflowChangePercent: null,
    topSpendingCategories: [],
    largestTransactions: [],
    pendingCharges: { count: 0, totalCents: 0 },
    ...overrides,
  };
}

function request(overrides: Partial<SummaryRequest> = {}): SummaryRequest {
  return { period: '7d', insights: insightsWith(), toolbox: {} as SummaryRequest['toolbox'], locale: 'pt-BR', ...overrides };
}

/** Splits the summary into its sentences, so each test can read one of them. */
function sentencesOf(summary: string): string[] {
  return summary.split(/(?<=[.!?])\s+/);
}

describe('MockLlmClient', () => {
  it('identifies itself as the mock source', () => {
    expect(new MockLlmClient().source).toBe('mock');
  });

  it('writes four sentences: balance, flows, where the money went, one point of attention', async () => {
    const summary = await new MockLlmClient().summarize(request());
    expect(sentencesOf(summary)).toHaveLength(4);
    expect(sentencesOf(summary)[0]).toBe('Seu saldo agora é de R$ 1.000,00.');
    expect(sentencesOf(summary)[1]).toBe('Nos últimos 7 dias entraram R$ 500,00 e saíram R$ 500,00.');
  });

  it('says there was no spending when no category has outflows', async () => {
    const summary = await new MockLlmClient().summarize(request({ insights: insightsWith({ topSpendingCategories: [] }) }));
    expect(sentencesOf(summary)[2]).toBe('Não houve gastos no período.');
  });

  it('names the single top category with its share, without a "followed by" list', async () => {
    const insights = insightsWith({ topSpendingCategories: [{ category: 'FOOD', totalCents: 30_000, sharePercent: 60 }] });
    const summary = await new MockLlmClient().summarize(request({ insights }));
    expect(sentencesOf(summary)[2]).toBe('A maior parte foi para Alimentação (60%).');
  });

  it('lists the other categories in lowercase after the top one, joined with " e "', async () => {
    const insights = insightsWith({
      topSpendingCategories: [
        { category: 'HOUSING', totalCents: 30_000, sharePercent: 50 },
        { category: 'FOOD', totalCents: 20_000, sharePercent: 33 },
        { category: 'TRANSPORT', totalCents: 10_000, sharePercent: 17 },
      ],
    });
    const summary = await new MockLlmClient().summarize(request({ insights }));
    expect(sentencesOf(summary)[2]).toBe('A maior parte foi para Moradia (50%), seguida de alimentação e transporte.');
  });

  it('points out pending charges first, with the count and total', async () => {
    const insights = insightsWith({
      pendingCharges: { count: 2, totalCents: 12_345 },
      outflowChangePercent: 80,
      outflowCents: 90_000,
    });
    const summary = await new MockLlmClient().summarize(request({ insights }));
    expect(sentencesOf(summary)[3]).toBe('Atenção: você tem 2 cobranças pendentes, somando R$ 123,45.');
  });

  it('uses the singular for exactly one pending charge', async () => {
    const insights = insightsWith({ pendingCharges: { count: 1, totalCents: 500 } });
    const summary = await new MockLlmClient().summarize(request({ insights }));
    expect(sentencesOf(summary)[3]).toContain('você tem 1 cobrança pendente, somando R$ 5,00.');
  });

  it('warns about spending growth when outflows rose by at least 20% and nothing is pending', async () => {
    const insights = insightsWith({ outflowChangePercent: 20, outflowCents: 60_000 });
    const summary = await new MockLlmClient().summarize(request({ insights }));
    expect(sentencesOf(summary)[3]).toBe('Atenção: seus gastos subiram 20% em relação ao período anterior.');
  });

  it('does not warn about spending growth below 20%', async () => {
    const insights = insightsWith({ outflowChangePercent: 19, outflowCents: 60_000, inflowCents: 90_000 });
    const summary = await new MockLlmClient().summarize(request({ insights }));
    expect(sentencesOf(summary)[3]).toBe('Nada fora do comum no período.');
  });

  it('does not warn about growth when the previous period had no outflows (null change)', async () => {
    const insights = insightsWith({ outflowChangePercent: null, outflowCents: 60_000, inflowCents: 90_000 });
    const summary = await new MockLlmClient().summarize(request({ insights }));
    expect(sentencesOf(summary)[3]).toBe('Nada fora do comum no período.');
  });

  it('warns when more money went out than came in and nothing else needs attention', async () => {
    const insights = insightsWith({ inflowCents: 10_000, outflowCents: 40_000, outflowChangePercent: 5 });
    const summary = await new MockLlmClient().summarize(request({ insights }));
    expect(sentencesOf(summary)[3]).toBe('Atenção: saiu mais dinheiro do que entrou no período.');
  });

  it('says nothing is unusual when money in is at least money out and spending is stable', async () => {
    const insights = insightsWith({ inflowCents: 50_000, outflowCents: 50_000, outflowChangePercent: 0 });
    const summary = await new MockLlmClient().summarize(request({ insights }));
    expect(sentencesOf(summary)[3]).toBe('Nada fora do comum no período.');
  });

  it('writes in English with the same rules when the locale is en', async () => {
    const insights = insightsWith({
      topSpendingCategories: [
        { category: 'FOOD', totalCents: 30_000, sharePercent: 60 },
        { category: 'TRANSPORT', totalCents: 20_000, sharePercent: 40 },
      ],
      pendingCharges: { count: 3, totalCents: 9_900 },
    });
    const summary = await new MockLlmClient().summarize(request({ insights, locale: 'en', period: '30d' }));
    expect(sentencesOf(summary)).toEqual([
      'Your balance is now R$1,000.00.',
      'In the last 30 days, R$500.00 came in and R$500.00 went out.',
      'Most of it went to Food (60%), followed by transport.',
      'Heads up: you have 3 pending charges, totaling R$99.00.',
    ]);
  });

  it('writes the English "no spending" and "more out than in" sentences', async () => {
    const quietSummary = await new MockLlmClient().summarize(request({ locale: 'en' }));
    expect(sentencesOf(quietSummary)[2]).toBe('There was no spending in the period.');
    expect(sentencesOf(quietSummary)[3]).toBe('Nothing out of the ordinary in the period.');

    const outSummary = await new MockLlmClient().summarize(
      request({ locale: 'en', insights: insightsWith({ inflowCents: 1, outflowCents: 2 }) }),
    );
    expect(sentencesOf(outSummary)[3]).toBe('Heads up: more money went out than came in during the period.');
  });

  it('writes the English growth warning with the percentage', async () => {
    const insights = insightsWith({ outflowChangePercent: 45, outflowCents: 60_000 });
    const summary = await new MockLlmClient().summarize(request({ insights, locale: 'en' }));
    expect(sentencesOf(summary)[3]).toBe('Heads up: your spending rose 45% compared with the previous period.');
  });

  it('writes the English singular pending charge', async () => {
    const insights = insightsWith({ pendingCharges: { count: 1, totalCents: 100 } });
    const summary = await new MockLlmClient().summarize(request({ insights, locale: 'en' }));
    expect(sentencesOf(summary)[3]).toBe('Heads up: you have 1 pending charge, totaling R$1.00.');
  });

  it('writes the English top-category sentence alone when no other category has spending', async () => {
    const insights = insightsWith({ topSpendingCategories: [{ category: 'FOOD', totalCents: 30_000, sharePercent: 60 }] });
    const summary = await new MockLlmClient().summarize(request({ insights, locale: 'en' }));
    expect(summary).toContain('Most of it went to Food (60%).');
    expect(summary).not.toContain(' followed by ');
  });
});
