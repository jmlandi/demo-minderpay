/**
 * What it is: map of the SCREENS' routes (server-rendered HTML).
 * Why it exists: separates the pages from the API. Each protected route receives `auth` (session required)
 *   explicitly — so it's clear, reading the list, which screens require sign-in.
 *   PRG pattern: every POST ends in a redirect, so reloading the page never repeats the action.
 * Used by: app.ts.
 */
import { Hono } from 'hono';
import type { WebControllers } from '../container.ts';
import type { WebEnv } from '../middlewares/session.ts';
import { idParamSchema } from '../validators/common.ts';
import { validate } from '../validators/validate.ts';
import {
  agentQuerySchema,
  chargeCreateFormSchema,
  chatFormSchema,
  clickFormSchema,
  idempotencyFormSchema,
  localeFormSchema,
  loginFormSchema,
  pixKeyEmailFormSchema,
  pixSendFormSchema,
  statementQuerySchema,
} from '../validators/web.validators.ts';

export function createWebRoutes(controllers: WebControllers, options: { webMode: boolean } = { webMode: false }): Hono<WebEnv> {
  const web = new Hono<WebEnv>();
  const { auth, maybeAuth, session, events, home, statement, pix, charges, cards, agent, welcome } = controllers;
  const withId = validate('param', idParamSchema);
  const withIdempotencyKey = validate('form', idempotencyFormSchema);

  // Public
  web.get('/entrar', (c) => session.showLogin(c, options.webMode));
  web.post('/entrar', validate('form', loginFormSchema), (c) => session.login(c, c.req.valid('form').customerId));
  web.post('/sair', maybeAuth, (c) => session.logout(c));
  web.post('/idioma', maybeAuth, validate('form', localeFormSchema), (c) => {
    const { idioma, voltar } = c.req.valid('form');
    return session.changeLocale(c, idioma, voltar);
  });

  // Clicks reported by public/js/track.js
  web.post('/events/click', maybeAuth, validate('form', clickFormSchema), (c) => {
    const { elementId, screen } = c.req.valid('form');
    return events.click(c, elementId, screen);
  });

  // Welcome page after "Sign in as…": shows a quote, then goes to home
  web.get('/boas-vindas', auth, (c) => welcome.show(c));

  // Home and statement
  web.get('/', auth, (c) => home.show(c));
  web.get('/extrato', auth, validate('query', statementQuerySchema), (c) => {
    const { aba, direcao, pagina } = c.req.valid('query');
    return aba === 'conversar' ? statement.showChat(c) : statement.show(c, direcao, pagina);
  });
  // Conversation with the statement agent
  web.post('/extrato/conversa', auth, validate('form', chatFormSchema), (c) => statement.ask(c, c.req.valid('form').pergunta));
  web.post('/extrato/conversa/nova', auth, (c) => statement.newConversation(c));

  // Pix: steps via GET (they don't move anything); sending via POST
  web.get('/pix', auth, (c) => pix.keyStep(c));
  web.get('/pix/valor', auth, (c) => pix.amountStep(c, c.req.query()));
  web.get('/pix/confirmar', auth, (c) => pix.confirmStep(c, c.req.query()));
  web.post('/pix', auth, validate('form', pixSendFormSchema), (c) => pix.send(c, c.req.valid('form')));
  web.get('/pix/comprovante/:id', auth, withId, (c) => pix.receipt(c, c.req.valid('param').id));

  // Pix: my keys (email only on the screens)
  const withEmail = validate('form', pixKeyEmailFormSchema);
  web.get('/pix/chaves', auth, (c) => pix.keys(c, c.req.query('ok')));
  web.post('/pix/chaves', auth, withEmail, (c) => pix.createKey(c, c.req.valid('form').email));
  web.post('/pix/chaves/:id/trocar', auth, withId, withEmail, (c) =>
    pix.replaceKey(c, c.req.valid('param').id, c.req.valid('form').email),
  );
  web.post('/pix/chaves/:id/excluir', auth, withId, (c) => pix.deleteKey(c, c.req.valid('param').id));

  // Charge
  web.get('/cobrar', auth, (c) => charges.show(c, c.req.query()));
  web.post('/cobrar', auth, validate('form', chargeCreateFormSchema), (c) => charges.create(c, c.req.valid('form')));
  web.post('/cobrar/:id/pagar', auth, withId, withIdempotencyKey, (c) =>
    charges.pay(c, c.req.valid('param').id, c.req.valid('form').idempotencyKey),
  );
  web.post('/cobrar/:id/cancelar', auth, withId, (c) => charges.cancel(c, c.req.valid('param').id));
  web.post('/cobrar/:id/reembolsar', auth, withId, withIdempotencyKey, (c) =>
    charges.refund(c, c.req.valid('param').id, c.req.valid('form').idempotencyKey),
  );

  // Cards
  web.get('/cartoes', auth, (c) => cards.show(c, c.req.query('ok')));
  web.post('/cartoes', auth, (c) => cards.issue(c));
  web.post('/cartoes/:id/bloquear', auth, withId, (c) => cards.changeStatus(c, c.req.valid('param').id, 'BLOCKED'));
  web.post('/cartoes/:id/desbloquear', auth, withId, (c) => cards.changeStatus(c, c.req.valid('param').id, 'ACTIVE'));

  // Agent
  web.get('/resumo', auth, validate('query', agentQuerySchema), (c) => {
    const { periodo, pergunta } = c.req.valid('query');
    return agent.show(c, periodo, pergunta);
  });

  return web;
}
