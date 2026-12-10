/**
 * What it is: the sign-in routes: /auth/login (screen), /auth/start (to Google), /auth/callback (back from Google),
 *   /auth/logout and, in local test mode only, /auth/dev (a sign-in without Google).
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
  /** Google client. Absent in local test mode: /start and /callback then answer 404. */
  oidc?: GoogleOidcClient;
  /** Local test sign-in address (DEV_LOGIN_EMAIL). Used only when oidc is absent. */
  devLoginEmail?: string;
  /** Domain shown on the screen after a refused sign-in (from ALLOWED_EMAIL_DOMAIN). */
  domain: string;
  /** Called with the email when a session ends by logout, so that user's per-user state can be dropped. */
  onSignOut?: (email: string) => void;
}

/** The /auth routes. Logout is protected by the CSRF check of the gate, which runs before these routes. */
export function createAuthRoutes({ sessions, oidc, devLoginEmail, domain, onSignOut }: AuthRoutesOptions): Hono {
  const app = new Hono();
  const devMode = oidc === undefined;

  app.get('/login', (c) =>
    c.html(<SignInPage domain={domain} refusedByDomain={c.req.query('erro') === 'dominio'} devLogin={devMode} />),
  );

  app.get('/start', (c) => {
    if (!oidc) return c.notFound();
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
    if (!oidc) return c.notFound();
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
      return c.redirect('/admin');
    } catch (error) {
      if (!(error instanceof AuthError)) throw error;
      console.log(`[auth] sign-in refused: ${error.reason}`);
      if (error.reason === 'wrong_domain' || error.reason === 'unverified_email') {
        return c.redirect('/auth/login?erro=dominio');
      }
      return c.text(CALLBACK_FAILED, 400);
    }
  });

  // Local test sign-in: a session for DEV_LOGIN_EMAIL without Google. Never mounted when Google is on.
  app.post('/dev', (c) => {
    if (!devMode || !devLoginEmail) return c.notFound();
    const id = sessions.create(devLoginEmail);
    setCookie(c, AUTH_COOKIE, id, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_MAX_AGE_SECONDS,
      secure: secureCookieFlag(c),
    });
    console.log('[auth] dev sign-in ok');
    return c.redirect('/admin');
  });

  app.post('/logout', (c) => {
    const id = getCookie(c, AUTH_COOKIE);
    const email = id ? sessions.get(id)?.email : undefined;
    if (id) sessions.destroy(id);
    if (email) onSignOut?.(email);
    const secure = secureCookieFlag(c);
    deleteCookie(c, AUTH_COOKIE, { path: '/', secure });
    deleteCookie(c, CUSTOMER_COOKIE, { path: '/', secure });
    return c.redirect('/auth/login', 302);
  });

  return app;
}
