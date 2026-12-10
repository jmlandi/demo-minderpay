/**
 * What it is: tests of the live feed of one workspace: where each event goes (simulation or sent), what an agent turn
 *   records, and that clearing the keys empties the feed.
 * Why it exists: the "Ao vivo" screen shows the feed. It must show the same status as the admin screen, and an agent turn
 *   must carry only the numbers the screen needs, never the text of a question or an answer.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { AgentTurnRecorder, type AgentTurn } from '../../../src/analytics/AgentTelemetry.ts';
import { WorkspaceAnalytics, NO_VENDOR_KEYS, type VendorKeys } from '../../../src/workspaces/WorkspaceAnalytics.ts';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const TRANSACTION_ID = '22222222-2222-4222-8222-222222222222';
const PIX = { accountId: ACCOUNT_ID, transactionId: TRANSACTION_ID, amountCents: 1500, isInternal: false } as const;
/** Placeholder key: repeated characters, so no secret scanner reads it as a real credential. */
const FAKE_BRAZE_KEY = '0'.repeat(16);
const SENT: VendorKeys = { ...NO_VENDOR_KEYS, brazeApiKey: FAKE_BRAZE_KEY, sendForReal: true };

/** Fake sender: nothing leaves the test. */
const noSend = async () => ({ ok: true, status: 200 });

function modesOf(analytics: WorkspaceAnalytics) {
  const entry = analytics.feed.recent(0, 1)[0];
  return Object.fromEntries((entry?.destinations ?? []).map((d) => [d.name, d.mode]));
}

describe('WorkspaceAnalytics live feed', () => {
  it('with no keys every destination of an event is a simulation', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.tracker.track('pix_sent', PIX);
    expect(modesOf(analytics)).toEqual({ amplitude: 'simulacao', braze: 'simulacao', airbridge: 'simulacao' });
  });

  it('a Braze key with send-for-real gives braze "enviado" and the others "simulacao"', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.configure(SENT);
    analytics.tracker.track('pix_sent', PIX);
    expect(modesOf(analytics)).toEqual({ amplitude: 'simulacao', braze: 'enviado', airbridge: 'simulacao' });
  });

  it('the Amplitude AI key alone does not make product events "enviado": they go to the product key only', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.configure({ ...NO_VENDOR_KEYS, amplitudeAiApiKey: FAKE_BRAZE_KEY, sendForReal: true });
    analytics.tracker.track('pix_sent', PIX);
    expect(modesOf(analytics).amplitude).toBe('simulacao');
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
    };
    analytics.telemetry.recordTurn(turn);
    const [entry] = analytics.feed.recent(0, 1);
    expect(entry?.kind).toBe('ai_turn');
    expect(entry?.name).toBe('balance-summary');
    expect(Object.keys(entry?.properties ?? {}).sort()).toEqual(
      ['accountId', 'fallback', 'inputTokens', 'latencyMs', 'model', 'modelCalls', 'outputTokens', 'provider', 'source', 'tools'].sort(),
    );
    expect(entry?.properties).toMatchObject({ modelCalls: 2, inputTokens: 130, outputTokens: 35, tools: 'get_balance', fallback: '-' });
    expect(entry?.destinations).toEqual([{ name: 'amplitude_ai', mode: 'simulacao' }]);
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
    });
    expect(analytics.feed.recent(0, 1)[0]?.properties).toMatchObject({ provider: '-', model: '-', tools: '-', fallback: 'timeout' });
  });

  it('an agent turn is "enviado" only with the AI key and send-for-real', () => {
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
    });
    expect(analytics.feed.recent(0, 1)[0]?.destinations).toEqual([{ name: 'amplitude_ai', mode: 'enviado' }]);
  });

  it('clear() empties the feed', () => {
    const analytics = new WorkspaceAnalytics({ post: noSend });
    analytics.tracker.track('pix_sent', PIX);
    analytics.clear();
    expect(analytics.feed.size()).toBe(0);
  });
});
