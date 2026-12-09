/**
 * What it is: health endpoint (`GET /api/health`).
 * Why it exists: a quick way to know whether the server is up (useful in scripts and monitoring).
 * Used by: routes/api.routes.ts.
 */
import type { Context } from 'hono';
import { sendData } from './responses.ts';

export class HealthApiController {
  /** Responds that the server is ok, with the current time. */
  check(c: Context) {
    return sendData(c, { status: 'ok', time: new Date().toISOString() });
  }
}
