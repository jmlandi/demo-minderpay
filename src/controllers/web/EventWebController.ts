/**
 * What it is: web controller that receives the clicks reported by public/js/track.js.
 * Why it exists: the browser reports to this app, not to a vendor, so keys stay on the server and every click
 *   goes through the tracking plan. The account comes from the session, never from the request body.
 * Used by: routes/web.routes.ts.
 */
import type { Context } from 'hono';
import type { IAnalyticsTracker } from '../../analytics/IAnalyticsTracker.ts';
import type { ClickId, Screen } from '../../analytics/trackingPlan.ts';
import type { WebEnv } from '../../middlewares/session.ts';

const HTTP_NO_CONTENT = 204;

export class EventWebController {
  constructor(private readonly analytics: IAnalyticsTracker) {}

  /** POST /events/click */
  click(c: Context<WebEnv>, elementId: ClickId, screen: Screen) {
    this.analytics.track('element_clicked', { elementId, screen, accountId: c.get('session')?.account.id });
    return c.body(null, HTTP_NO_CONTENT);
  }
}
