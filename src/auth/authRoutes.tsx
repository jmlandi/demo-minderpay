/**
 * What it is: the sign-in routes: /auth/login (screen), /auth/start (to Google), /auth/callback (back from Google)
 *   and /auth/logout.
 * Why it exists: only a verified @minders.io Google account gets a session, and that session is the only key to a workspace.
 *   The log lines name the outcome and the reason, never the email.
 * Used by: auth/gatedApp.ts (mounted under /auth).
 */
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureCookieFlag } from '../middlewares/secureCookies.ts';
import { SignInPage } from './AuthPage.tsx';
import { AuthError, type GoogleOidcClient } from './GoogleOidcClient.ts';
import { codeChallengeFor } from './pkce.ts';
import type { SessionStore } from './SessionStore.ts';

/** Holds the sign-in state between /auth/start and /auth/callback (10 minutes, path /auth). */
export const STATE_COOKIE = 'mp_oauth_state';
/** Holds the session id (12 hours, path /). */
export const AUTH_COOKIE = 'mp_auth';
/** The workspace's own "signed-in customer" cookie: cleared on logout too. */
const CUSTOMER_COOKIE = 'mp_customer';
const STATE_MAX_AGE_SECONDS = 10 * 60;
const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;
const CALLBACK_FAILED = 'Não foi possível concluir a entrada. Volte à página de entrada e tente de novo.';

export interface AuthRoutesOptions {
  sessions: SessionStore;
  oidc: GoogleOidcClient;
  /** Domain shown on the screen after a refused sign-in (from ALLOWED_EMAIL_DOMAIN). */
  domain: string;
}

/** The /auth routes. Logout is protected by the CSRF check of the gate, which runs before these routes. */
export function createAuthRoutes({ sessions, oidc, domain }: AuthRoutesOptions): Hono {
  const app = new Hono();

  app.get('/login', (c) => c.html(<SignInPage domain={domain} refusedByDomain={c.req.query('erro') === 'dominio'} />));

  app.get('/start', (c) => {
    const pending = sessions.createPending();
    setCookie(c, STATE_COOKIE, pending.state, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/auth',
      maxAge: STATE_MAX_AGE_SECONDS,
      secure: secureCookieFlag(c),
    });
    const url = oidc.authorizationUrl({
      state: pending.state,
      nonce: pending.nonce,
      codeChallenge: codeChallengeFor(pending.verifier),
    });
    return c.redirect(url);
  });

  app.get('/callback', async (c) => {
    const state = c.req.query('state');
    const cookieState = getCookie(c, STATE_COOKIE);
    const code = c.req.query('code');
    deleteCookie(c, STATE_COOKIE, { path: '/auth', secure: secureCookieFlag(c) });
    // The state must come back in the query AND match the cookie of this browser; it works only once.
    if (!state || !cookieState || state !== cookieState) return c.text(CALLBACK_FAILED, 400);
    const pending = sessions.takePending(state);
    if (!pending || !code) return c.text(CALLBACK_FAILED, 400);

    try {
      const { email } = await oidc.exchange(code, pending.verifier, pending.nonce);
      const id = sessions.create(email);
      setCookie(c, AUTH_COOKIE, id, {
        httpOnly: true,
        sameSite: 'Lax',
        path: '/',
        maxAge: SESSION_MAX_AGE_SECONDS,
        secure: secureCookieFlag(c),
      });
      console.log('[auth] sign-in ok');
      return c.redirect('/');
    } catch (error) {
      if (!(error instanceof AuthError)) throw error;
      console.log(`[auth] sign-in refused: ${error.reason}`);
      if (error.reason === 'wrong_domain' || error.reason === 'unverified_email') {
        return c.redirect('/auth/login?erro=dominio');
      }
      return c.text(CALLBACK_FAILED, 400);
    }
  });

  app.post('/logout', (c) => {
    const id = getCookie(c, AUTH_COOKIE);
    if (id) sessions.destroy(id);
    const secure = secureCookieFlag(c);
    deleteCookie(c, AUTH_COOKIE, { path: '/', secure });
    deleteCookie(c, CUSTOMER_COOKIE, { path: '/', secure });
    return c.redirect('/auth/login', 302);
  });

  return app;
}
