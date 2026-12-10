/**
 * What it is: tests of the tracking plan: the check before sending, the routing to providers, and the rules the
 *   plan itself must follow.
 * Why it exists: these are the guarantees that let someone add an event or a provider without leaking data.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GovernedTracker } from '../../../src/analytics/GovernedTracker.ts';
import type { AnalyticsEvent, IAnalyticsDestination } from '../../../src/analytics/IAnalyticsTracker.ts';
import { renderTrackingPlan } from '../../../src/analytics/renderTrackingPlan.ts';
import { renderedScreen, screenFor } from '../../../src/analytics/screens.ts';
import { CLICK_IDS, TRACKING_PLAN } from '../../../src/analytics/trackingPlan.ts';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const TRANSACTION_ID = '22222222-2222-4222-8222-222222222222';
const PIX = { accountId: ACCOUNT_ID, transactionId: TRANSACTION_ID, amountCents: 1500, isInternal: false };

function recorder() {
  const seen: AnalyticsEvent[] = [];
  const destination: IAnalyticsDestination = { track: (event) => void seen.push(event) };
  return { seen, destination };
}

function setup() {
  const amplitude = recorder();
  const braze = recorder();
  const airbridge = recorder();
  const lines: string[] = [];
  const tracker = new GovernedTracker(
    { amplitude: amplitude.destination, braze: braze.destination, airbridge: airbridge.destination },
    (line) => lines.push(line),
  );
  return { tracker, amplitude, braze, airbridge, lines };
}

describe('GovernedTracker', () => {
  it('sends screens and clicks to Amplitude only, and money events to every provider', () => {
    const { tracker, amplitude, braze, airbridge } = setup();
    tracker.track('page_viewed', { screen: 'home', locale: 'en' });
    tracker.track('element_clicked', { elementId: 'nav_pix', screen: 'home' });
    tracker.track('pix_sent', PIX);

    expect(amplitude.seen).toEqual(['page_viewed', 'element_clicked', 'pix_sent']);
    expect(braze.seen).toEqual(['pix_sent']);
    expect(airbridge.seen).toEqual(['pix_sent']);
  });

  it('drops an event with a property that is not in the plan, without logging its value', () => {
    const { tracker, amplitude, lines } = setup();
    tracker.track('pix_sent', { ...PIX, email: 'ana@example.com' } as typeof PIX);

    expect(amplitude.seen).toEqual([]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('analytics_rejected');
    expect(lines[0]).not.toContain('ana@example.com');
  });

  it('drops personal data hidden in an id field', () => {
    const { tracker, amplitude, lines } = setup();
    tracker.track('pix_sent', { ...PIX, accountId: 'ana@example.com' });
    tracker.track('pix_sent', { ...PIX, accountId: '529.982.247-25' });

    expect(amplitude.seen).toEqual([]);
    expect(lines.join()).not.toMatch(/example\.com|529\.982/);
  });

  it('rejects an 11-digit CPF or a phone number sent as an id', () => {
    const { tracker, amplitude, lines } = setup();
    tracker.track('pix_sent', { ...PIX, accountId: '11144477735' });
    tracker.track('pix_sent', { ...PIX, accountId: '11987654321' });

    expect(amplitude.seen).toEqual([]);
    expect(lines.join()).not.toMatch(/11144477735|11987654321/);
  });

  it('accepts a real UUID as an id', () => {
    const { tracker, amplitude } = setup();
    tracker.track('pix_sent', PIX);

    expect(amplitude.seen).toEqual(['pix_sent']);
  });

  it('never throws, even for an unknown event (analytics must not break a payment)', () => {
    const { tracker, amplitude } = setup();
    expect(() => tracker.track('not_in_the_plan' as 'pix_sent', PIX)).not.toThrow();
    expect(amplitude.seen).toEqual([]);
  });
});

describe('tracking plan rules', () => {
  it('names every event in snake_case, object_action', () => {
    for (const name of Object.keys(TRACKING_PLAN)) expect(name).toMatch(/^[a-z]+(_[a-z]+)+$/);
  });

  it('has no property that could hold personal data or typed text', () => {
    const forbidden = /^(cpf|cnpj|document|email|name|holderName|phone|pixKey|keyValue|description|question|message|url)$/i;
    for (const entry of Object.values(TRACKING_PLAN)) {
      for (const property of Object.keys(entry.properties.shape)) expect(property).not.toMatch(forbidden);
    }
  });

  it('every click id is used by some screen', () => {
    const views = new URL('../../../src/views/', import.meta.url);
    const source = readdirSync(views, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.tsx'))
      .map((file) => readFileSync(new URL(file, views), 'utf8'))
      .join('\n');
    // The bottom bar builds its ids from the item key.
    const unused = CLICK_IDS.filter((id) => !id.startsWith('nav_') && !source.includes(`'${id}'`) && !source.includes(`"${id}"`));

    expect(unused).toEqual([]);
    expect(source).toContain('`nav_${item.key}`');
  });

  it('docs/TRACKING_PLAN.md is up to date (run `npm run tracking-plan`)', () => {
    const document = readFileSync(new URL('../../../docs/TRACKING_PLAN.md', import.meta.url), 'utf8');
    expect(document).toBe(renderTrackingPlan());
  });
});

describe('screenFor', () => {
  it('names screens without ids or query values', () => {
    expect(screenFor('/pix/receipt/123')).toBe('pix_receipt');
    expect(screenFor('/statement', 'chat')).toBe('statement_chat');
    expect(screenFor('/api/health')).toBeNull();
    expect(screenFor('constructor')).toBeNull();
  });
});

describe('screenFor: the renamed paths keep the analytics screen names', () => {
  // Expected names copied from main, where these screens had Portuguese paths.
  it.each([
    ['/', undefined, 'home'],
    ['/sign-in', undefined, 'sign_in'],
    ['/welcome', undefined, 'welcome'],
    ['/statement', undefined, 'statement'],
    ['/statement', 'chat', 'statement_chat'],
    ['/summary', undefined, 'summary'],
    ['/pix', undefined, 'pix_key'],
    ['/pix/amount', undefined, 'pix_amount'],
    ['/pix/confirm', undefined, 'pix_confirm'],
    ['/pix/receipt/123', undefined, 'pix_receipt'],
    ['/pix/keys', undefined, 'pix_keys'],
    ['/charges', undefined, 'charges'],
    ['/cards', undefined, 'cards'],
  ])('%s (tab %s) is %s', (path, tab, screen) => {
    expect(screenFor(path, tab)).toBe(screen);
  });

  it.each([
    ['/pix', 'pix_confirm'],
    ['/pix/keys', 'pix_keys'],
    ['/pix/keys/123/replace', 'pix_keys'],
    ['/sign-in', 'sign_in'],
    ['/charges', 'charges'],
  ])('a form that comes back from POST %s is %s', (path, screen) => {
    expect(renderedScreen('POST', path)).toBe(screen);
  });
});
