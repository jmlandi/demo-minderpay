/**
 * What it is: middleware that figures out the request language (cookie `mp_locale`) and makes the translation kit
 *   available in `c.get('i18n')`; plus the functions that store the choice in the cookie.
 * Why it exists: the header's PT | EN button stores the choice; each page reads it from here, without repeating logic.
 *   Without a cookie (or with an unknown value), the language is Portuguese.
 *   The API (/api) stays in Portuguese: this middleware only affects the screens.
 * Used by: app.ts (for all routes) and SessionWebController (switch language).
 */
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { createI18n, type I18n } from '../i18n/index.ts';
import { DEFAULT_LOCALE, isLocale, type Locale } from '../i18n/locales.ts';
import { secureCookieFlag } from './secureCookies.ts';

const LOCALE_COOKIE = 'mp_locale';
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
/** Control characters (0x00-0x1F, 0x7F) and backslashes: refused in a return path (decision 138). */
const UNSAFE_RETURN_CHARS = /[\u0000-\u001f\u007f\\]/;
/** Stand-in origin used only to parse the return path; never sent anywhere. */
const RETURN_ORIGIN = 'http://local';

/** Teaches Hono that `c.get('i18n')` exists on every route. Docs: https://hono.dev/docs/api/context#contextvariablemap */
declare module 'hono' {
  interface ContextVariableMap {
    i18n: I18n;
  }
}

/** Reads the cookie and prepares the language's texts and formatters. */
export function localeMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    const fromCookie = getCookie(c, LOCALE_COOKIE);
    c.set('i18n', createI18n(isLocale(fromCookie) ? fromCookie : DEFAULT_LOCALE));
    await next();
  };
}

/** Stores the chosen language (not personal data; lasts one year). */
export function saveLocale(c: Context, locale: Locale): void {
  setCookie(c, LOCALE_COOKIE, locale, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: ONE_YEAR_SECONDS,
    secure: secureCookieFlag(c),
  });
}

/** Language kit of the request (with the default, if the middleware didn't run — e.g., unit tests). */
export function i18nOf(c: Context): I18n {
  return c.get('i18n') ?? createI18n(DEFAULT_LOCALE);
}

/**
 * Where to go back to after switching language. Only accepts internal paths ("/statement?tab=..."):
 * "//site.com", "https://...", "/\\site" or "/.//site" become "/" (avoids redirecting outside the app).
 */
export function safeReturnPath(raw: string | undefined): string {
  if (!raw || !raw.startsWith('/') || UNSAFE_RETURN_CHARS.test(raw)) return '/';
  let target: URL;
  try {
    target = new URL(raw, RETURN_ORIGIN);
  } catch {
    return '/';
  }
  // A browser drops tabs and newlines inside a redirect target, and "/\\host" reads as "//host": the URL must stay on our origin.
  if (target.origin !== RETURN_ORIGIN) return '/';
  const path = `${target.pathname}${target.search}`;
  // The origin check passes "/.//host" (the parser drops the "/."), but the redirect would read "//host" as another site.
  return path.startsWith('//') ? '/' : path;
}
