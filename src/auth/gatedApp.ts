/**
 * What it is: the outer app of the web deployment. It checks the host name, sets the headers and the CSRF check, serves
 *   the static files, the sign-in routes and the admin panel (/admin), and sends every other request to the signed-in user's workspace.
 * Why it exists: in web mode no request reaches a workspace without a verified Google sign-in (decision 152).
 * Used by: server.ts (web mode only). Local mode uses app.ts directly, as before.
 */
import { serveStatic } from '@hono/node-server/serve-static';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { hostGuard } from '../middlewares/hostGuard.ts';
import { secureCookiesMiddleware } from '../middlewares/secureCookies.ts';
import { securityHeaders } from '../middlewares/securityHeaders.ts';
import { createAdminRoutes, type LiveOptions } from '../admin/adminRoutes.tsx';
import type { AdminService } from '../admin/AdminService.ts';
import { createWorkspaceDispatcher } from '../workspaces/dispatcher.tsx';
import type { WorkspaceRegistry } from '../workspaces/WorkspaceRegistry.ts';
import { createAuthRoutes, AUTH_COOKIE } from './authRoutes.tsx';
import type { GoogleOidcClient } from './GoogleOidcClient.ts';
import type { SessionStore } from './SessionStore.ts';

const STATIC_PREFIX = /^\/static/;

export interface GatedAppOptions {
  /** One workspace per signed-in user. */
  registry: Pick<WorkspaceRegistry, 'open'>;
  /** Sessions and pending sign-ins. */
  sessions: SessionStore;
  /** Google sign-in client. Absent in local test mode (DEV_LOGIN_EMAIL): the test sign-in is used instead. */
  oidc?: GoogleOidcClient;
  /** Local test sign-in address (DEV_LOGIN_EMAIL). Used only when oidc is absent. */
  devLoginEmail?: string;
  /** The admin panel's actions (keys, workspace reset and delete). */
  admin: AdminService;
  /** AI calls per day, shown on the admin overview. */
  dailyLimit: number;
  /** Timing of the "Ao vivo" stream. Tests shorten it; the app uses the defaults. */
  live?: LiveOptions;
  /** Called with the email when a user signs out, so their keys are dropped. */
  onSignOut?: (email: string) => void;
  /** Host names the app answers to (loopback names, HOST and the PUBLIC_URL host). */
  allowedHosts: readonly string[];
  /** true on the https deployment: cookies get the Secure attribute. */
  secureCookies: boolean;
  /** Email domain that may sign in (lowercase). */
  domain: string;
  /** Public address of the app. Its origin is the only origin the CSRF check accepts. */
  publicUrl: string;
}

/** Builds the gate: host check, headers, CSRF, static files, sign-in routes, then the workspace of the signed-in user. */
export function createGatedApp(options: GatedAppOptions): Hono {
  const app = new Hono();

  app.use('*', hostGuard(options.allowedHosts));
  app.use('*', securityHeaders());
  app.use('*', secureCookiesMiddleware(options.secureCookies));
  // Health check for the VM and Caddy: plain "ok", no data, no sign-in. Answered before the CSRF check and the sign-in gate.
  app.get('/healthz', (c) => c.text('ok'));
  // Every unsafe request must come from our own site: a form on another site cannot sign anyone out or change data.
  app.use('*', csrf({ origin: new URL(options.publicUrl).origin }));

  // The same stylesheets, scripts and images as app.ts (the sign-in pages use them too).
  app.use(
    '/static/*',
    serveStatic({ root: './public', rewriteRequestPath: (path) => path.replace(STATIC_PREFIX, '') }),
  );

  const currentEmail = (c: Context) => {
    const id = getCookie(c, AUTH_COOKIE);
    return id ? (options.sessions.get(id)?.email ?? null) : null;
  };

  app.route(
    '/auth',
    createAuthRoutes({
      sessions: options.sessions,
      oidc: options.oidc,
      devLoginEmail: options.devLoginEmail,
      domain: options.domain,
      onSignOut: options.onSignOut,
    }),
  );
  app.route(
    '/admin',
    createAdminRoutes({ service: options.admin, currentEmail, dailyLimit: options.dailyLimit, live: options.live }),
  );

  app.all('*', createWorkspaceDispatcher(options.registry, currentEmail));

  // Errors show no details. A refused request (the CSRF 403) keeps its own answer.
  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    console.log(`[app] unexpected error: ${error.name}`);
    return c.text('Erro interno.', 500);
  });

  return app;
}
