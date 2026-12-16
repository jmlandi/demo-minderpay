/**
 * What it is: a dry-run test of one account's whole path through createAnalyticsWiring: sign in, view a page, ask a
 *   statement chat question, and sign out.
 * Why it exists: shows that the product line and the agent events printed by the SDK carry the same session_id, and
 *   that signing out closes it. Nothing is sent: every key is empty, and the lines are read from `log` and the SDK's output.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AgentTurn, AgentTurnRecorder } from '../../../src/analytics/AgentTelemetry.ts';
import { createAnalyticsWiring } from '../../../src/analytics/analyticsWiring.ts';

const ACCOUNT = '11111111-1111-4111-8111-111111111111';

function statementChatTurn(accountId: string): AgentTurn {
  const recorder = new AgentTurnRecorder();
  recorder.recordModelCall({ provider: 'openai', model: 'gpt-5.4-nano', latencyMs: 5, inputTokens: 10, outputTokens: 4, errorType: null });
  return {
    agentName: 'statement-chat',
    accountId,
    sessionId: 'conv-1',
    endsSession: false,
    source: 'llm',
    latencyMs: 9,
    recorder,
    fallbackErrorType: null,
    userText: 'quanto gastei?',
    replyText: 'R$ 10,00',
    replyMessageId: 'reply-1',
  };
}

/** Wires everything in dry run, and returns what the product console and the SDK printed (parsed JSON lines). */
function dryRunWiring() {
  const printed = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const productLines: string[] = [];
  const wiring = createAnalyticsWiring({
    dryRun: true,
    amplitude: { apiKey: '', aiApiKey: '', serverZone: 'US' },
    braze: { apiKey: '', endpoint: 'https://rest.iad-01.braze.com' },
    airbridge: { apiToken: '', appName: 'minders-pay', packageName: 'com.minders.pay.demo' },
    log: (line) => productLines.push(line),
  });
  const parse = (lines: string[]) => lines.filter((line) => line.startsWith('{')).map((line) => JSON.parse(line) as Record<string, unknown>);
  return {
    wiring,
    product: () => parse(productLines).filter((line) => line.type === 'analytics'),
    agent: () => parse(printed.mock.calls.flat().map(String)),
  };
}

afterEach(() => vi.restoreAllMocks());

describe('one session across product and agent events (dry run)', () => {
  it('sign in, view a page, ask a chat question: every line of the account shares one session_id', () => {
    const { wiring, product, agent } = dryRunWiring();
    wiring.tracker.track('signed_in', { accountId: ACCOUNT });
    wiring.tracker.track('page_viewed', { accountId: ACCOUNT, screen: 'home', locale: 'pt-BR' });
    wiring.telemetry.recordTurn(statementChatTurn(ACCOUNT));

    const productIds = product().map((line) => line.session_id);
    const agentIds = agent().map((line) => line.session_id);
    expect(productIds).toHaveLength(2);
    expect(agentIds.length).toBeGreaterThanOrEqual(2);
    expect(typeof productIds[0]).toBe('number');
    expect(new Set([...productIds, ...agentIds]).size).toBe(1);
  });

  it('signing out closes the session: the next event of the account has a new one', async () => {
    const { wiring, product } = dryRunWiring();
    wiring.tracker.track('signed_in', { accountId: ACCOUNT });
    wiring.tracker.track('signed_out', { accountId: ACCOUNT });
    await new Promise((resolve) => setTimeout(resolve, 2));
    wiring.tracker.track('signed_in', { accountId: ACCOUNT });

    const [first, out, again] = product().map((line) => line.session_id);
    expect(out).toBe(first);
    expect(again).not.toBe(first);
  });

  it('the printed product line keeps session_id out of the properties', () => {
    const { wiring, product } = dryRunWiring();
    wiring.tracker.track('signed_in', { accountId: ACCOUNT });

    expect(product()[0]?.properties).toEqual({ accountId: ACCOUNT });
  });
});
