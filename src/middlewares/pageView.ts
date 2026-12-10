/**
 * What it is: middleware that records `page_viewed` after a screen is served successfully.
 * Why it exists: counting on the server works without JavaScript and needs no vendor autocapture.
 *   Redirects, errors, the API and static files are not page views.
 * Used by: app.ts.
 */
import type { Context, MiddlewareHandler } from 'hono';
import type { IAnalyticsTracker } from '../analytics/IAnalyticsTracker.ts';
import { screenFor } from '../analytics/screens.ts';
import { i18nOf } from './locale.ts';
import type { WebEnv } from './session.ts';

const HTTP_OK = 200;

/** Records one page view per screen served. */
export function pageViewMiddleware(analytics: IAnalyticsTracker): MiddlewareHandler {
  return async (c, next) => {
    await next();
    if (c.req.method !== 'GET' || c.res.status !== HTTP_OK) return;
    const screen = screenFor(c.req.path, c.req.query('aba'));
    if (!screen) return;
    // The route's session middleware has already run; public screens have no session.
    const accountId = (c as Context<WebEnv>).get('session')?.account.id;
    analytics.track('page_viewed', { screen, locale: i18nOf(c).locale, accountId });
  };
}
