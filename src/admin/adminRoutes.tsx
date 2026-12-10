/**
 * What it is: the /admin routes: three tabs (GET) and the forms that change the signed-in user's keys and workspace (POST).
 * Why it exists: the admin is a web page for the analyst; every POST answers with a redirect and a fixed message code,
 *   so no user text is ever shown back on the page.
 * Used by: auth/gatedApp.ts (mounted at /admin, after the sign-in routes and before the workspace).
 */
import type { Context } from 'hono';
import { Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { keysFormSchema } from './keySchemas.ts';
import { AdminService } from './AdminService.ts';
import { AdminLayout, DatabasePage, KeysPage, OverviewPage, type AdminTab } from './AdminPages.tsx';

export interface AdminRoutesOptions {
  service: AdminService;
  /** The signed-in email, or null when nobody is signed in. */
  currentEmail: (c: Context) => string | null;
  /** AI calls per day, shown on the overview. */
  dailyLimit: number;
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
export function createAdminRoutes({ service, currentEmail, dailyLimit }: AdminRoutesOptions): Hono {
  const app = new Hono();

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
