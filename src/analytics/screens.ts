/**
 * What it is: translates a request path into the screen name used by analytics.
 * Why it exists: page views and clicks report a screen name, never the URL (the Pix steps put the key,
 *   which can be an email, in the query string).
 * Used by: middlewares/pageView.ts and app.ts (puts the name on <body> for the click script).
 */
import type { Screen } from './trackingPlan.ts';

const SCREEN_BY_PATH: Record<string, Screen> = {
  '/': 'home',
  '/sign-in': 'sign_in',
  '/welcome': 'welcome',
  '/statement': 'statement',
  '/summary': 'summary',
  '/pix': 'pix_key',
  '/pix/amount': 'pix_amount',
  '/pix/confirm': 'pix_confirm',
  '/pix/keys': 'pix_keys',
  '/charges': 'charges',
  '/cards': 'cards',
};
const RECEIPT_PATH = /^\/pix\/receipt\/[^/]+$/;

/** Screen shown by a GET of this path and its `tab` query value, or null when the path is not a screen. */
export function screenFor(path: string, tab?: string): Screen | null {
  if (path === '/statement' && tab === 'chat') return 'statement_chat';
  if (RECEIPT_PATH.test(path)) return 'pix_receipt';
  return Object.hasOwn(SCREEN_BY_PATH, path) ? (SCREEN_BY_PATH[path] ?? null) : null;
}

/** Screen being rendered, including forms that come back with an error after a POST. */
export function renderedScreen(method: string, path: string, tab?: string): Screen {
  if (method === 'POST' && path === '/pix') return 'pix_confirm';
  if (method === 'POST' && path.startsWith('/pix/keys')) return 'pix_keys';
  return screenFor(path, tab) ?? 'error';
}
