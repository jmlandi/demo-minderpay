/**
 * What it is: tests of what chat text leaves the app through agent telemetry, using the real @amplitude/ai SDK on
 *   top of a fake Amplitude client.
 * Why it exists: text may be sent only when the user chose to send for real, and personal data in it must be
 *   redacted. In dry run the SDK prints events, so chat text must not be in them. Nothing leaves this machine.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type AgentTurn, AgentTurnRecorder } from '../../../src/analytics/AgentTelemetry.ts';
import { type AnalyticsOptions, createAnalyticsWiring } from '../../../src/analytics/analyticsWiring.ts';

interface SentEvent {
  event_type: string;
  event_properties: Record<string, unknown>;
}

const { createInstance, clients } = vi.hoisted(() => {
  const clients: { apiKey: string | null; sent: unknown[] }[] = [];
  const createInstance = vi.fn(() => {
    const record: { apiKey: string | null; sent: unknown[] } = { apiKey: null, sent: [] };
    clients.push(record);
    return {
      init: (apiKey: string) => {
        record.apiKey = apiKey;
      },
      track: (event: unknown) => {
        record.sent.push(event);
      },
      flush: () => ({ promise: Promise.resolve() }),
    };
  });
  return { createInstance, clients };
});

vi.mock('@amplitude/analytics-node', () => ({
  createInstance,
  Types: { LogLevel: { None: 0, Error: 1, Warn: 2, Info: 3, Verbose: 4, Debug: 5 } },
}));

const ACCOUNT = '11111111-1111-4111-8111-111111111111';

function options(overrides: { dryRun?: boolean; apiKey?: string; aiApiKey?: string } = {}): AnalyticsOptions {
  return {
    dryRun: overrides.dryRun ?? false,
    amplitude: {
      apiKey: overrides.apiKey ?? 'amp-product-key',
      aiApiKey: overrides.aiApiKey ?? 'amp-ai-key',
      serverZone: 'US',
    },
    braze: { apiKey: '', endpoint: 'https://rest.iad-01.braze.com' },
    airbridge: { apiToken: '', appName: 'minders-pay', packageName: 'com.minders.pay.demo' },
    log: () => undefined,
  };
}

function chatTurn(userText: string, replyText: string): AgentTurn {
  const recorder = new AgentTurnRecorder();
  recorder.recordToolCall({ name: 'search_transactions', latencyMs: 3, success: true, input: { text: userText }, output: { note: replyText } });
  recorder.recordModelCall({ provider: 'openai', model: 'gpt-5.4-nano', latencyMs: 5, inputTokens: 10, outputTokens: 4, errorType: null });
  return {
    agentName: 'statement-chat',
    accountId: ACCOUNT,
    sessionId: 'conv-1',
    endsSession: false,
    source: 'llm',
    latencyMs: 9,
    recorder,
    fallbackErrorType: null,
    userText,
    replyText,
    replyMessageId: 'reply-1',
  };
}

/** Everything the agent telemetry client was given, as one string. */
function sentText(): string {
  return JSON.stringify(clients[1]?.sent ?? []);
}

function sentEvents(): SentEvent[] {
  return (clients[1]?.sent ?? []) as SentEvent[];
}

beforeEach(() => {
  clients.length = 0;
});

describe('agent telemetry content', () => {
  it('content mode full when live: the question, the reply and the tool content are sent', () => {
    createAnalyticsWiring(options()).telemetry.recordTurn(chatTurn('quanto gastei com transporte', 'Você gastou R$ 54,40.'));

    expect(sentEvents().map((event) => event.event_properties['[Agent] Content Mode'])).toEqual(['full', 'full', 'full']);
    expect(sentText()).toContain('quanto gastei com transporte');
    expect(sentText()).toContain('Você gastou R$ 54,40.');
    expect(sentText()).toContain('[Agent] Tool Input');
    expect(sentText()).toContain('[Agent] Tool Output');
  });

  it('metadata_only in dry run: nothing is sent and the printed lines hold no chat text', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    createAnalyticsWiring(options({ dryRun: true })).telemetry.recordTurn(chatTurn('segredo da pergunta', 'segredo da resposta'));

    const printed = warn.mock.calls.flat().join('\n');
    warn.mockRestore();
    expect(printed).toContain('metadata_only');
    expect(printed).not.toContain('segredo');
    expect(sentEvents()).toHaveLength(0);
  });

  it('with no key at all, stays metadata_only and sends nothing, even with send-for-real on', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    createAnalyticsWiring(options({ apiKey: '', aiApiKey: '' })).telemetry.recordTurn(chatTurn('segredo', 'segredo'));

    const printed = warn.mock.calls.flat().join('\n');
    warn.mockRestore();
    expect(printed).not.toContain('segredo');
    expect(sentEvents()).toHaveLength(0);
  });

  it.each([
    ['a CPF with dots', '123.456.789-09'],
    ['a CPF without dots', '12345678909'],
    ['a CNPJ', '12.345.678/0001-95'],
    ['a CNPJ without punctuation', '12345678000195'],
    ['a Brazilian phone', '(11) 91234-5678'],
    ['a Brazilian phone with country code', '+55 11 91234-5678'],
    ['an email', 'ana@example.com'],
  ])('redacts %s in the question, the reply and the tool content', (_label, secret) => {
    createAnalyticsWiring(options()).telemetry.recordTurn(chatTurn(`meu dado: ${secret} ok`, `anotei ${secret}.`));

    expect(sentText()).toContain('meu dado: ');
    expect(sentText()).not.toContain(secret);
  });

  it.each([
    ['a CPF with spaces', '123 456 789 09', '[cpf]'],
    ['a CPF with a slash', '123.456.789/09', '[cpf]'],
    ['a CPF with commas', '123,456,789-09', '[cpf]'],
    ['a phone with dots', '11.91234.5678', '[phone]'],
    ['a mobile without area code', '91234-5678', '[phone]'],
    ['a spaced mobile without area code', '9 1234 5678', '[phone]'],
    ['a mobile without area code or separators', '912345678', '[phone]'],
    ['a landline without area code', '3456-7890', '[phone]'],
  ])('masks the whole of %s', (_label, secret, placeholder) => {
    createAnalyticsWiring(options()).telemetry.recordTurn(chatTurn(`meu dado: ${secret} ok`, `anotei ${secret}.`));

    expect(sentText()).toContain(`meu dado: ${placeholder} ok`);
    expect(sentText()).toContain(`anotei ${placeholder}.`);
    expect(sentText()).not.toContain(secret);
  });

  it.each([
    ['a money amount', 'R$ 1.234,56'],
    ['an amount in the hundreds of millions', 'R$ 123.456.789,09'],
    ['the same amount written in English', 'R$ 123,456,789.09'],
    ['an amount in cents', '"amountCents":12345678'],
    ['a date', '24/11/2026'],
    ['two dates side by side', '01/11/2026 24/11/2026'],
    ['an ISO date', '2026-11-24'],
    ['an id with number groups', 'a1b2c3d4-1234-5678-9abc-def012345678'],
  ])('does not mask %s', (_label, plain) => {
    createAnalyticsWiring(options()).telemetry.recordTurn(chatTurn('quanto?', `foi ${plain} ok`));

    expect(sentText()).toContain(JSON.stringify(`foi ${plain} ok`).slice(1, -1));
  });

  it('keeps amounts and dates readable', () => {
    const reply = 'Em 10/12/2026 você gastou R$ 12.345,67 em 3 lançamentos.';
    createAnalyticsWiring(options()).telemetry.recordTurn(chatTurn('quanto?', reply));

    expect(sentText()).toContain(reply);
  });

  it('AI key fallback: with no AI key, agent events go out with the product key', () => {
    createAnalyticsWiring(options({ aiApiKey: '' })).telemetry.recordTurn(chatTurn('oi', 'olá'));

    expect(clients[1]?.apiKey).toBe('amp-product-key');
    expect(sentEvents().length).toBeGreaterThan(0);
  });

  it('an AI key, when filled in, wins over the product key', () => {
    createAnalyticsWiring(options());

    expect(clients[1]?.apiKey).toBe('amp-ai-key');
  });

  it('marks the events with the environment it was built for', () => {
    createAnalyticsWiring({ ...options(), environment: 'production' }).telemetry.recordTurn(chatTurn('oi', 'olá'));

    expect(sentEvents()[0]?.event_properties).toMatchObject({ '[Agent] Env': 'production' });
  });
});
