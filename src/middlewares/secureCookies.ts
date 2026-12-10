/**
 * What it is: a per-request flag that says whether our cookies must carry the Secure attribute.
 * Why it exists: on the https web deployment the browser must send the cookies only over https. Locally (http) the flag
 *   would stop the cookies from working, so it stays off there (the default).
 * Used by: app.ts and auth/gatedApp.ts (set it per app), session.ts, locale.ts and auth/authRoutes.tsx (read it).
 */
import type { Context, MiddlewareHandler } from 'hono';

/** Teaches Hono that `c.get('secureCookies')` exists on every route. Docs: https://hono.dev/docs/api/context#contextvariablemap */
declare module 'hono' {
  interface ContextVariableMap {
    secureCookies: boolean;
  }
}

/** Stores the flag for every request of the app that uses this middleware. */
export function secureCookiesMiddleware(secure: boolean): MiddlewareHandler {
  return async (c, next) => {
    c.set('secureCookies', secure);
    await next();
  };
}

/** True when the cookies of this request must carry the Secure attribute. */
export function secureCookieFlag(c: Context): boolean {
  return c.get('secureCookies') === true;
}
