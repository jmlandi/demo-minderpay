/**
 * What it is: creates the Hono application — middlewares, static files, routes and error handling.
 * Why it exists: separating "building the app" from "starting the server" lets us test the whole app
 *   without opening a network port (the tests call `app.request(...)`).
 * Used by: server.ts and integration tests.
 */
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { jsxRenderer } from 'hono/jsx-renderer';
import { renderedScreen } from './analytics/screens.ts';
import type { Container } from './container.ts';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.tsx';
import { hostGuard, LOOPBACK_HOSTS } from './middlewares/hostGuard.ts';
import { localeMiddleware } from './middlewares/locale.ts';
import { pageViewMiddleware } from './middlewares/pageView.ts';
import { secureCookiesMiddleware } from './middlewares/secureCookies.ts';
import { securityHeaders } from './middlewares/securityHeaders.ts';
import { createApiRoutes } from './routes/api.routes.ts';
import { createWebRoutes } from './routes/web.routes.ts';
import { AppLayout } from './views/layouts/AppLayout.tsx';

const STATIC_PREFIX = /^\/static/;

/** Settings for the app; the server passes the `HOST` names, tests use the defaults. */
export interface AppOptions {
  /** Host names the app answers to (see hostGuard). Defaults to the loopback names. */
  allowedHosts?: readonly string[];
  /** true = our cookies carry the Secure attribute (the https web deployment). Default false (local mode). */
  secureCookies?: boolean;
  /** true = web mode (sign-in with Google or the local test sign-in): /sign-in shows the panel link and sign-out. */
  webMode?: boolean;
}

/** Builds and returns the app ready to receive requests. */
export function createApp(container: Container, options: AppOptions = {}): Hono {
  const app = new Hono();

  // First of all: a request with an unknown Host name never reaches a route or a static file (decision 142).
  app.use('*', hostGuard(options.allowedHosts ?? LOOPBACK_HOSTS));

  // Browser protections on every page and API response (decision 141).
  app.use('*', securityHeaders());

  // Health check (same as the web deployment): plain "ok", no data, no sign-in.
  app.get('/healthz', (c) => c.text('ok'));

  // Cookies get the Secure attribute only on the https web deployment (see secureCookies.ts).
  app.use('*', secureCookiesMiddleware(options.secureCookies ?? false));

  // CSS, images and the click script: /static/styles/base.css → public/styles/base.css
  app.use(
    '/static/*',
    serveStatic({ root: './public', rewriteRequestPath: (path) => path.replace(STATIC_PREFIX, '') }),
  );

  // Screen language (cookie mp_locale): available in c.get('i18n') and in the components' useI18n().
  app.use('*', localeMiddleware());

  // Our own page view tracking (no vendor autocapture).
  app.use('*', pageViewMiddleware(container.analytics));

  // Every web page uses the same layout; the page calls `c.render(<Content />, { title })`.
  app.use(
    '*',
    jsxRenderer(({ children, title, nav, signedIn, immersive, refreshTo }, c) => {
      const screen = renderedScreen(c.req.method, c.req.path, c.req.query('tab'));
      return AppLayout({ title, nav, signedIn, immersive, refreshTo, screen, children });
    }),
  );

  app.route('/api', createApiRoutes(container.api));
  app.route('/', createWebRoutes(container.web, { webMode: options.webMode ?? false }));

  app.notFound(notFoundHandler);
  app.onError(errorHandler);
  return app;
}
