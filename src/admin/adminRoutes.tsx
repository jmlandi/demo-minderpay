/**
 * What it is: the /admin routes: three tabs (GET) and the forms that change the signed-in user's keys and workspace (POST).
 * Why it exists: the admin is a web page for the analyst; every POST answers with a redirect and a fixed message code,
 *   so no user text is ever shown back on the page.
 *   GET /live/stream is the live feed (server-sent events): the browser gets each event as it happens.
 * Used by: auth/gatedApp.ts (mounted at /admin, after the sign-in routes and before the workspace).
 */
import type { Context } from 'hono';
import { Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { streamSSE } from 'hono/streaming';
import { keysFormSchema } from './keySchemas.ts';
import { AdminService } from './AdminService.ts';
import { AdminLayout, type AdminTab } from './AdminLayout.tsx';
import { DatabasePage, GuidePage, KeysPage, LivePage, OverviewPage } from './AdminPages.tsx';
import { StreamLimiter } from '../live/StreamLimiter.ts';

/** Comment line sent on an idle stream: keeps proxies from closing it, and checks the sign-in again. */
const HEARTBEAT_MS = 25_000;
/** A stream ends after this long; the browser opens a new one by itself (Last-Event-ID keeps its place). */
const MAX_STREAM_MS = 30 * 60 * 1000;
/** Most events sent in one go when the browser catches up. */
const BACKLOG_LIMIT = 200;

/** Timing of the live stream. Tests pass shorter values. */
export interface LiveOptions {
  heartbeatMs?: number;
  maxStreamMs?: number;
}

export interface AdminRoutesOptions {
  service: AdminService;
  /** The signed-in email, or null when nobody is signed in. */
  currentEmail: (c: Context) => string | null;
  /** AI calls per day, shown on the overview. */
  dailyLimit: number;
  /** Timing of the live stream. */
  live?: LiveOptions;
}

/** The id the browser sends when it reconnects. Anything that is not a positive whole number means "from the start". */
function parseLastEventId(value: string | undefined): number {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

/** Fixed messages for ?ok= and ?error=. The page never prints a value from the URL. */
const OK_MESSAGES = new Map<string, string>([
  ['keys-saved', 'Keys saved.'],
  ['keys-deleted', 'All keys were deleted.'],
  ['database-reset', 'Database reset with the demo data.'],
  ['database-deleted', 'Database deleted. Your next visit creates the demo again.'],
  ['cleaned', 'Cleanup done.'],
]);
const ERROR_MESSAGES = new Map<string, string>([
  ['keys', 'A key or address is not valid. Nothing changed: your old keys were kept.'],
  ['confirm', 'To delete the database, check the confirmation box.'],
]);

/** The /admin routes. Every route needs a signed-in user; otherwise the browser goes to the sign-in page. */
export function createAdminRoutes({ service, currentEmail, dailyLimit, live = {} }: AdminRoutesOptions): Hono {
  const app = new Hono();
  const heartbeatMs = live.heartbeatMs ?? HEARTBEAT_MS;
  const maxStreamMs = live.maxStreamMs ?? MAX_STREAM_MS;
  const streams = new StreamLimiter();

  app.use('*', async (c, next) => {
    if (!currentEmail(c)) return c.redirect('/auth/login');
    await next();
  });

  const page = (c: Context, tab: AdminTab, content: (email: string) => Child) => {
    const email = currentEmail(c) ?? '';
    const ok = c.req.query('ok') ?? '';
    const removed = Number(c.req.query('n'));
    const message =
      ok === 'cleaned' && Number.isSafeInteger(removed) ? `${removed} removed.` : OK_MESSAGES.get(ok);
    const error = ERROR_MESSAGES.get(c.req.query('error') ?? '');
    return c.html(
      <AdminLayout tab={tab} email={email} message={message} error={error}>
        {content(email)}
      </AdminLayout>,
    );
  };

  app.get('/', (c) =>
    page(c, 'overview', (email) => <OverviewPage overview={service.overview(email)} dailyLimit={dailyLimit} />),
  );

  app.get('/live', (c) => page(c, 'live', () => <LivePage />));

  app.get('/guide', (c) => page(c, 'guide', () => <GuidePage />));

  app.get('/live/stream', (c) => {
    // Only GET opens a stream: a HEAD request would take a slot that nothing frees.
    if (c.req.method !== 'GET') return c.body(null, 405, { Allow: 'GET' });
    const email = currentEmail(c) ?? '';
    if (!streams.tryOpen(email)) return c.text('Too many open connections.', 429);
    const feed = service.feed(email);
    const lastId = parseLastEventId(c.req.header('last-event-id'));
    c.header('X-Accel-Buffering', 'no');
    return streamSSE(c, async (stream) => {
      let cursor = lastId;
      let dirty = true;
      let finished = false;
      let wake: (() => void) | null = null;
      const unsubscribe = feed.subscribe(() => {
        dirty = true;
        wake?.();
      });
      const end = () => {
        finished = true;
        wake?.();
      };
      let released = false;
      /** Frees the slot once: at the first of the browser leaving, the maximum time, or the end of the loop. */
      const release = () => {
        if (released) return;
        released = true;
        streams.close(email);
      };
      /** False once the person has signed out: nothing more is sent on a stream of a signed-out browser. */
      const stillSignedIn = () => currentEmail(c) === email;
      stream.onAbort(() => {
        end();
        release();
      });
      // The timer frees the slot even when a write is stuck on a browser that never reads.
      const maxTimer = setTimeout(() => {
        end();
        release();
        if (!stream.closed) stream.abort();
      }, maxStreamMs);
      /** Resolves with true when the heartbeat time passed with nothing new. */
      const waitForNews = () =>
        new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => {
            wake = null;
            resolve(true);
          }, heartbeatMs);
          wake = () => {
            clearTimeout(timer);
            wake = null;
            resolve(false);
          };
        });
      try {
        while (!finished) {
          if (dirty) {
            dirty = false;
            for (const entry of feed.recent(cursor, BACKLOG_LIMIT)) {
              // Checked before every event, not only at the heartbeat: a signed-out browser gets nothing more.
              if (finished || !stillSignedIn()) {
                finished = true;
                break;
              }
              await stream.writeSSE({ id: String(entry.id), event: 'entry', data: JSON.stringify(entry) });
              cursor = entry.id;
            }
            continue;
          }
          const timedOut = await waitForNews();
          if (finished || !stillSignedIn()) break;
          if (timedOut) await stream.write(': ping\n\n');
        }
      } catch {
        // The browser went away mid-write: nothing to report, the cleanup below still runs.
      } finally {
        clearTimeout(maxTimer);
        unsubscribe();
        release();
      }
    });
  });

  app.get('/keys', (c) => page(c, 'keys', (email) => <KeysPage keys={service.keys(email)} />));

  app.get('/database', (c) =>
    page(c, 'database', (email) => <DatabasePage lastUsedMs={service.overview(email).lastUsedMs} />),
  );

  app.post('/keys', async (c) => {
    const email = currentEmail(c) ?? '';
    const body = await c.req.parseBody();
    const field = (name: string) => {
      const value = body[name];
      return typeof value === 'string' ? value : '';
    };
    const parsed = keysFormSchema.safeParse({
      amplitudeApiKey: field('amplitudeApiKey'),
      amplitudeAiApiKey: field('amplitudeAiApiKey'),
      amplitudeServerZone: field('amplitudeServerZone'),
      brazeApiKey: field('brazeApiKey'),
      brazeEndpoint: field('brazeEndpoint'),
      airbridgeApiToken: field('airbridgeApiToken'),
      airbridgeAppName: field('airbridgeAppName'),
      airbridgePackageName: field('airbridgePackageName'),
    });
    if (!parsed.success) return c.redirect('/admin/keys?error=keys', 303);
    service.saveKeys(email, parsed.data, field('sendForReal') === 'on');
    return c.redirect('/admin/keys?ok=keys-saved', 303);
  });

  app.post('/keys/delete', (c) => {
    service.clearKeys(currentEmail(c) ?? '');
    return c.redirect('/admin/keys?ok=keys-deleted', 303);
  });

  app.post('/database/reset', (c) => {
    service.resetDatabase(currentEmail(c) ?? '');
    return c.redirect('/admin/database?ok=database-reset', 303);
  });

  app.post('/database/delete', async (c) => {
    const body = await c.req.parseBody();
    if (body.confirm !== 'yes') return c.redirect('/admin/database?error=confirm', 303);
    service.deleteDatabase(currentEmail(c) ?? '');
    return c.redirect('/admin/database?ok=database-deleted', 303);
  });

  app.post('/database/cleanup', (c) => {
    const removed = service.cleanParked();
    return c.redirect(`/admin/database?ok=cleaned&n=${removed}`, 303);
  });

  return app;
}
