/**
 * What it is: creates the Hono application — middlewares, static files, routes and error handling.
 * Why it exists: separating "building the app" from "starting the server" lets us test the whole app
 *   without opening a network port (the tests call `app.request(...)`).
 * Used by: server.ts and integration tests.
 */
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { jsxRenderer } from 'hono/jsx-renderer';
import { secureHeaders } from 'hono/secure-headers';
import type { Container } from './container.ts';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.tsx';
import { hostGuard, LOOPBACK_HOSTS } from './middlewares/hostGuard.ts';
import { localeMiddleware } from './middlewares/locale.ts';
import { createApiRoutes } from './routes/api.routes.ts';
import { createWebRoutes } from './routes/web.routes.ts';
import { AppLayout } from './views/layouts/AppLayout.tsx';

const STATIC_PREFIX = /^\/static/;

/** Settings for the app; the server passes the `HOST` names, tests use the defaults. */
export interface AppOptions {
  /** Host names the app answers to (see hostGuard). Defaults to the loopback names. */
  allowedHosts?: readonly string[];
}

/** Builds and returns the app ready to receive requests. */
export function createApp(container: Container, options: AppOptions = {}): Hono {
  const app = new Hono();

  // First of all: a request with an unknown Host name never reaches a route or a static file (decision 135).
  app.use('*', hostGuard(options.allowedHosts ?? LOOPBACK_HOSTS));

  // Browser protections on every page and API response (decision 141).
  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
      xFrameOptions: 'DENY',
      xContentTypeOptions: 'nosniff',
      referrerPolicy: 'no-referrer',
    }),
  );

  // CSS and images: /static/styles/base.css → public/styles/base.css
  app.use(
    '/static/*',
    serveStatic({ root: './public', rewriteRequestPath: (path) => path.replace(STATIC_PREFIX, '') }),
  );

  // Screen language (cookie mp_locale): available in c.get('i18n') and in the components' useI18n().
  app.use('*', localeMiddleware());

  // Every web page uses the same layout; the page calls `c.render(<Content />, { title })`.
  app.use('*', jsxRenderer(({ children, title, nav, signedIn }) => AppLayout({ title, nav, signedIn, children })));

  app.route('/api', createApiRoutes(container.api));
  app.route('/', createWebRoutes(container.web));

  app.notFound(notFoundHandler);
  app.onError(errorHandler);
  return app;
}
