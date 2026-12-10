/**
 * What it is: translates a request path into the screen name used by analytics.
 * Why it exists: page views and clicks report a screen name, never the URL (the Pix steps put the key,
 *   which can be an email, in the query string).
 * Used by: middlewares/pageView.ts and app.ts (puts the name on <body> for the click script).
 */
import type { Screen } from './trackingPlan.ts';

const SCREEN_BY_PATH: Record<string, Screen> = {
  '/': 'home',
  '/entrar': 'sign_in',
  '/boas-vindas': 'welcome',
  '/extrato': 'statement',
  '/resumo': 'summary',
  '/pix': 'pix_key',
  '/pix/valor': 'pix_amount',
  '/pix/confirmar': 'pix_confirm',
  '/pix/chaves': 'pix_keys',
  '/cobrar': 'charges',
  '/cartoes': 'cards',
};
const RECEIPT_PATH = /^\/pix\/comprovante\/[^/]+$/;

/** Screen shown by a GET of this path, or null when the path is not a screen. `tab` is the `aba` query value. */
export function screenFor(path: string, tab?: string): Screen | null {
  if (path === '/extrato' && tab === 'conversar') return 'statement_chat';
  if (RECEIPT_PATH.test(path)) return 'pix_receipt';
  return Object.hasOwn(SCREEN_BY_PATH, path) ? (SCREEN_BY_PATH[path] ?? null) : null;
}

/** Screen being rendered, including forms that come back with an error after a POST. */
export function renderedScreen(method: string, path: string, tab?: string): Screen {
  if (method === 'POST' && path === '/pix') return 'pix_confirm';
  if (method === 'POST' && path.startsWith('/pix/chaves')) return 'pix_keys';
  return screenFor(path, tab) ?? 'error';
}
