/**
 * What it is: the /admin routes: three tabs (GET) and the forms that change the signed-in user's keys and workspace (POST).
 * Why it exists: the admin is a web page for the analyst; every POST answers with a redirect and a fixed message code,
 *   so no user text is ever shown back on the page.
 *   GET /ao-vivo/stream is the live feed (server-sent events): the browser gets each event as it happens.
 * Used by: auth/gatedApp.ts (mounted at /admin, after the sign-in routes and before the workspace).
 */
import type { Context } from 'hono';
import { Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { streamSSE } from 'hono/streaming';
import { keysFormSchema } from './keySchemas.ts';
import { AdminService } from './AdminService.ts';
import { AdminLayout, DatabasePage, GuidePage, KeysPage, LivePage, OverviewPage, type AdminTab } from './AdminPages.tsx';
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

/** Fixed messages for ?ok= and ?erro=. The page never prints a value from the URL. */
const OK_MESSAGES = new Map<string, string>([
  ['chaves-salvas', 'Chaves salvas.'],
  ['chaves-apagadas', 'Todas as chaves foram apagadas.'],
  ['banco-recriado', 'Banco recriado com os dados de demonstração.'],
  ['banco-apagado', 'Banco apagado. A próxima visita cria a demo de novo.'],
  ['limpos', 'Limpeza feita.'],
]);
const ERROR_MESSAGES = new Map<string, string>([
  ['chaves', 'Alguma chave ou endereço não é válido. Nada foi trocado: as chaves antigas foram mantidas.'],
  ['confirmar', 'Para apagar o banco, marque a confirmação.'],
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
      ok === 'limpos' && Number.isSafeInteger(removed) ? `${removed} removidos.` : OK_MESSAGES.get(ok);
    const error = ERROR_MESSAGES.get(c.req.query('erro') ?? '');
    return c.html(
      <AdminLayout tab={tab} email={email} message={message} error={error}>
        {content(email)}
      </AdminLayout>,
    );
  };

  app.get('/', (c) =>
    page(c, 'visao', (email) => <OverviewPage overview={service.overview(email)} dailyLimit={dailyLimit} />),
  );

  app.get('/ao-vivo', (c) => page(c, 'ao-vivo', () => <LivePage />));

  app.get('/guia', (c) => page(c, 'guia', () => <GuidePage />));

  app.get('/ao-vivo/stream', (c) => {
    // Only GET opens a stream: a HEAD request would take a slot that nothing frees.
    if (c.req.method !== 'GET') return c.body(null, 405, { Allow: 'GET' });
    const email = currentEmail(c) ?? '';
    if (!streams.tryOpen(email)) return c.text('Muitas conexões abertas.', 429);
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

  app.get('/chaves', (c) => page(c, 'chaves', (email) => <KeysPage keys={service.keys(email)} />));

  app.get('/banco', (c) =>
    page(c, 'banco', (email) => <DatabasePage lastUsedMs={service.overview(email).lastUsedMs} />),
  );

  app.post('/chaves', async (c) => {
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
    if (!parsed.success) return c.redirect('/admin/chaves?erro=chaves', 303);
    service.saveKeys(email, parsed.data, field('enviarDeVerdade') === 'on');
    return c.redirect('/admin/chaves?ok=chaves-salvas', 303);
  });

  app.post('/chaves/apagar', (c) => {
    service.clearKeys(currentEmail(c) ?? '');
    return c.redirect('/admin/chaves?ok=chaves-apagadas', 303);
  });

  app.post('/banco/reset', (c) => {
    service.resetDatabase(currentEmail(c) ?? '');
    return c.redirect('/admin/banco?ok=banco-recriado', 303);
  });

  app.post('/banco/apagar', async (c) => {
    const body = await c.req.parseBody();
    if (body.confirmar !== 'sim') return c.redirect('/admin/banco?erro=confirmar', 303);
    service.deleteDatabase(currentEmail(c) ?? '');
    return c.redirect('/admin/banco?ok=banco-apagado', 303);
  });

  app.post('/banco/limpar', (c) => {
    const removed = service.cleanParked();
    return c.redirect(`/admin/banco?ok=limpos&n=${removed}`, 303);
  });

  return app;
}
