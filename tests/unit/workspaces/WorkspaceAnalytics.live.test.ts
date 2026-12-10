/**
 * What it is: tests of the live feed of one workspace: where each event goes (simulation or sent), what an agent turn
 *   records, and that clearing the keys empties the feed.
 * Why it exists: the "Ao vivo" screen shows the feed. It must show the same status as the admin screen, and an agent turn
 *   must carry only the numbers the screen needs, never the text of a question or an answer.
 * Used by: `npm test`.
 */
import { describe, expect, it, vi } from 'vitest';
import { AgentTurnRecorder, type AgentTurn } from '../../../src/analytics/AgentTelemetry.ts';
import { WorkspaceAnalytics, NO_VENDOR_KEYS, type VendorKeys } from '../../../src/workspaces/WorkspaceAnalytics.ts';

/** What the fake Amplitude client was given. Faking the client keeps "send for real" tests off the network. */
const sent = vi.hoisted(() => [] as { event_type: string; event_properties?: Record<string, unknown> }[]);

vi.mock('@amplitude/analytics-node', () => ({
  createInstance: () => ({
    init: () => undefined,
    track: (event: (typeof sent)[number]) => void sent.push(event),
    flush: () => ({ promise: Promise.resolve() }),
  }),
  Types: { LogLevel: { None: 0, Error: 1, Warn: 2, Info: 3, Verbose: 4, Debug: 5 } },
}));

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const TRANSACTION_ID = '22222222-2222-4222-8222-222222222222';
const PIX = { accountId: ACCOUNT_ID, transactionId: TRANSACTION_ID, amountCents: 1500, isInternal: false } as const;
/** Placeholder key: repeated characters, so no secret scanner reads it as a real credential. */
const FAKE_BRAZE_KEY = '0'.repeat(16);
const SENT: VendorKeys = { ...NO_VENDOR_KEYS, brazeApiKey: FAKE_BRAZE_KEY, sendForReal: true };

/** Fake sender: nothing leaves the test. */
const noSend = async () => ({ ok: true, status: 200 });

/** The three text fields of an agent turn. */
const TEXT = { userText: 'pergunta secreta', replyText: 'resposta secreta', replyMessageId: 'reply-1' };

function modesOf(analytics: WorkspaceAnalytics) {
  const entry = analytics.feed.recent(0, 1)[0];
  return Object.fromEntries((entry?.destinations ?? []).map((d) => [d.name, d.mode]));
}

describe('WorkspaceAnalytics live feed', () => {
  it('with no keys every destination of an event is a simulation', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.tracker.track('pix_sent', PIX);
    expect(modesOf(analytics)).toEqual({ amplitude: 'dry_run', braze: 'dry_run', airbridge: 'dry_run' });
  });

  it('a Braze key with send-for-real gives braze "sent" and the others "dry_run"', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.configure(SENT);
    analytics.tracker.track('pix_sent', PIX);
    expect(modesOf(analytics)).toEqual({ amplitude: 'dry_run', braze: 'sent', airbridge: 'dry_run' });
  });

  it('the Amplitude AI key alone does not make product events "sent": they go to the product key only', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.configure({ ...NO_VENDOR_KEYS, amplitudeAiApiKey: FAKE_BRAZE_KEY, sendForReal: true });
    analytics.tracker.track('pix_sent', PIX);
    expect(modesOf(analytics).amplitude).toBe('dry_run');
  });

  it('a rejected event is recorded with the field names only, and goes nowhere', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.tracker.track('pix_sent', { ...PIX, amountCents: 'muito' as unknown as number });
    const [entry] = analytics.feed.recent(0, 1);
    expect(entry).toMatchObject({ kind: 'rejected', name: 'pix_sent', destinations: [], properties: { campos: 'amountCents' } });
  });

  it('an agent turn records exactly the allowed properties, with no text', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    const recorder = new AgentTurnRecorder();
    recorder.noteAttempt('anthropic', 'claude-test');
    recorder.recordModelCall({ provider: 'anthropic', model: 'claude-test', latencyMs: 40, inputTokens: 120, outputTokens: 30, errorType: null });
    recorder.recordModelCall({ provider: 'anthropic', model: 'claude-test', latencyMs: 20, inputTokens: 10, outputTokens: 5, errorType: null });
    recorder.recordToolCall({ name: 'get_balance', latencyMs: 3, success: true });
    const turn: AgentTurn = {
      agentName: 'balance-summary',
      accountId: ACCOUNT_ID,
      sessionId: 'session-1',
      endsSession: true,
      source: 'llm',
      latencyMs: 75,
      recorder,
      fallbackErrorType: null,
      ...TEXT,
    };
    analytics.telemetry.recordTurn(turn);
    const [entry] = analytics.feed.recent(0, 1);
    expect(entry?.kind).toBe('ai_turn');
    expect(entry?.name).toBe('balance-summary');
    expect(Object.keys(entry?.properties ?? {}).sort()).toEqual(
      ['accountId', 'fallback', 'inputTokens', 'latencyMs', 'model', 'modelCalls', 'outputTokens', 'provider', 'source', 'tools'].sort(),
    );
    expect(entry?.properties).toMatchObject({ modelCalls: 2, inputTokens: 130, outputTokens: 35, tools: 'get_balance', fallback: '-' });
    expect(entry?.destinations).toEqual([{ name: 'amplitude_ai', mode: 'dry_run' }]);
  });

  it('an agent turn with no attempt and no tools shows "-" for those fields', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.telemetry.recordTurn({
      agentName: 'statement-chat',
      accountId: ACCOUNT_ID,
      sessionId: 'session-2',
      endsSession: false,
      source: 'mock',
      latencyMs: 5,
      recorder: new AgentTurnRecorder(),
      fallbackErrorType: 'timeout',
      ...TEXT,
    });
    expect(analytics.feed.recent(0, 1)[0]?.properties).toMatchObject({ provider: '-', model: '-', tools: '-', fallback: 'timeout' });
  });

  it('an agent turn is "sent" only with the AI key and send-for-real', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.configure({ ...SENT, amplitudeAiApiKey: 'ai-key-7777' });
    analytics.telemetry.recordTurn({
      agentName: 'balance-summary',
      accountId: ACCOUNT_ID,
      sessionId: 'session-3',
      endsSession: true,
      source: 'mock',
      latencyMs: 1,
      recorder: new AgentTurnRecorder(),
      fallbackErrorType: null,
      ...TEXT,
    });
    expect(analytics.feed.recent(0, 1)[0]?.destinations).toEqual([{ name: 'amplitude_ai', mode: 'sent' }]);
  });

  it('live feed has no text: not the question, the reply or tool content', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    const recorder = new AgentTurnRecorder();
    recorder.recordToolCall({ name: 'search_transactions', latencyMs: 1, success: true, input: { text: 'segredo' }, output: 'segredo' });
    analytics.telemetry.recordTurn({ ...chatTurn(), recorder });

    const feed = JSON.stringify(analytics.feed.recent(0, 10));
    expect(feed).toContain('search_transactions');
    expect(feed).not.toContain('secreta');
    expect(feed).not.toContain('segredo');
  });

  it.each([
    ['only the product key', { amplitudeApiKey: FAKE_BRAZE_KEY }, 'sent', 'active'],
    ['only the AI key', { amplitudeAiApiKey: FAKE_BRAZE_KEY }, 'sent', 'active'],
    ['no Amplitude key', {}, 'dry_run', 'no_key'],
  ] as const)('AI key fallback: with %s, an agent turn shows "%s"', (_label, keys, mode, status) => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.configure({ ...NO_VENDOR_KEYS, ...keys, sendForReal: true });
    analytics.telemetry.recordTurn(chatTurn());

    expect(modesOf(analytics)).toEqual({ amplitude_ai: mode });
    expect(analytics.status().amplitude).toBe(status);
  });

  it('passes votes and session ends on to the current wiring', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.configure({ ...NO_VENDOR_KEYS, amplitudeApiKey: FAKE_BRAZE_KEY, sendForReal: true });
    sent.length = 0;
    analytics.telemetry.recordFeedback({ agentName: 'statement-chat', accountId: ACCOUNT_ID, sessionId: 's', messageId: 'm', value: 'up' });
    analytics.telemetry.endSession('statement-chat', ACCOUNT_ID, 's');

    expect(sent.map((event) => event.event_type)).toEqual(['[Agent] Score', '[Agent] Session End']);
  });

  it('marks agent events with the environment of the server', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend, environment: 'production' });
    analytics.configure({ ...NO_VENDOR_KEYS, amplitudeApiKey: FAKE_BRAZE_KEY, sendForReal: true });
    sent.length = 0;
    analytics.telemetry.recordTurn(chatTurn());

    expect(sent[0]?.event_properties).toMatchObject({ '[Agent] Env': 'production' });
  });

  it('clear() empties the feed', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.tracker.track('pix_sent', PIX);
    analytics.clear();
    expect(analytics.feed.size()).toBe(0);
  });
});

function chatTurn(): AgentTurn {
  return {
    agentName: 'statement-chat',
    accountId: ACCOUNT_ID,
    sessionId: 'session-4',
    endsSession: false,
    source: 'mock',
    latencyMs: 1,
    recorder: new AgentTurnRecorder(),
    fallbackErrorType: null,
    ...TEXT,
  };
}
