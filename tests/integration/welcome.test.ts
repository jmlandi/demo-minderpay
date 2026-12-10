/**
 * What it is: integration tests of the welcome page (after "Sign in as…"), through the real app and SQLite.
 * Why it exists: the redirect, the 3-second refresh, the quote, the first name and the access rule must all hold together.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { screenFor } from '../../src/analytics/screens.ts';
import { LocalQuoteSource } from '../../src/quotes/LocalQuoteSource.ts';
import { OTHER_VALID_CPF, personInput } from '../fixtures.ts';
import { createTestApp } from './testApp.ts';

const HOST = { host: 'localhost:3000' };

/** Same escaping as the JSX output, so a quote with an apostrophe still matches the HTML. */
function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Creates one customer with an open account and returns the app plus that customer. */
function setup() {
  const testApp = createTestApp();
  const { services } = testApp.container;
  const customer = services.customers.create(personInput({ name: 'Marina Duarte', document: OTHER_VALID_CPF }));
  services.accounts.open(customer.id);
  return { ...testApp, customer };
}

/** POST /entrar as the form does, and returns the session cookie. */
async function signIn(app: ReturnType<typeof setup>['app'], customerId: string): Promise<{ cookie: string; location: string | null }> {
  const response = await app.request('/entrar', {
    method: 'POST',
    headers: { ...HOST, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ customerId }),
  });
  return { cookie: (response.headers.get('set-cookie') ?? '').split(';')[0] ?? '', location: response.headers.get('location') };
}

describe('welcome page', () => {
  it('"Sign in as…" goes to the welcome page', async () => {
    const { app, customer } = setup();
    const { location } = await signIn(app, customer.id);
    expect(location).toBe('/boas-vindas');
  });

  it('shows one local quote, the first name, a 3-second refresh to home and a skip link', async () => {
    const { app, customer } = setup();
    const { cookie } = await signIn(app, customer.id);

    const response = await app.request('/boas-vindas', { headers: { ...HOST, cookie } });
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(html).toContain('content="3;url=/"');
    expect(html).toContain('href="/"');
    expect(html).toContain('Olá, Marina.');
    expect(html).toContain('m-html--immersive');
    expect(html).not.toContain('m-bottom-nav');
    expect(html).not.toContain('class="m-header');

    const quotes = await new LocalQuoteSource().fetchQuotes();
    expect(quotes.some((quote) => html.includes(escapeHtml(quote.text)))).toBe(true);
  });

  it('without a session, redirects to "Sign in as…"', async () => {
    const { app } = setup();
    const response = await app.request('/boas-vindas', { headers: HOST });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/entrar');
  });

  it('is the "welcome" screen for analytics', () => {
    expect(screenFor('/boas-vindas')).toBe('welcome');
  });
});
