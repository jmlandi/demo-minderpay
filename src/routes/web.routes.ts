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
  chatFeedbackFormSchema,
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
  web.get('/sign-in', (c) => session.showLogin(c, options.webMode));
  web.post('/sign-in', validate('form', loginFormSchema), (c) => session.login(c, c.req.valid('form').customerId));
  web.post('/sign-out', maybeAuth, (c) => session.logout(c));
  web.post('/language', maybeAuth, validate('form', localeFormSchema), (c) => {
    const { locale, back } = c.req.valid('form');
    return session.changeLocale(c, locale, back);
  });

  // Clicks reported by public/js/track.js
  web.post('/events/click', maybeAuth, validate('form', clickFormSchema), (c) => {
    const { elementId, screen } = c.req.valid('form');
    return events.click(c, elementId, screen);
  });

  // Welcome page after "Sign in as…": shows a quote, then goes to home
  web.get('/welcome', auth, (c) => welcome.show(c));

  // Home and statement
  web.get('/', auth, (c) => home.show(c));
  web.get('/statement', auth, validate('query', statementQuerySchema), (c) => {
    const { tab, direction, page, busy } = c.req.valid('query');
    return tab === 'chat' ? statement.showChat(c, busy === '1') : statement.show(c, direction, page);
  });
  // Conversation with the statement agent
  web.post('/statement/chat', auth, validate('form', chatFormSchema), (c) => statement.ask(c, c.req.valid('form').question));
  web.post('/statement/chat/new', auth, (c) => statement.newConversation(c));
  web.post('/statement/chat/feedback', auth, validate('form', chatFeedbackFormSchema), (c) => {
    const { messageId, value } = c.req.valid('form');
    return statement.giveFeedback(c, messageId, value);
  });

  // Pix: steps via GET (they don't move anything); sending via POST
  web.get('/pix', auth, (c) => pix.keyStep(c));
  web.get('/pix/amount', auth, (c) => pix.amountStep(c, c.req.query()));
  web.get('/pix/confirm', auth, (c) => pix.confirmStep(c, c.req.query()));
  web.post('/pix', auth, validate('form', pixSendFormSchema), (c) => pix.send(c, c.req.valid('form')));
  web.get('/pix/receipt/:id', auth, withId, (c) => pix.receipt(c, c.req.valid('param').id));

  // Pix: my keys (email only on the screens)
  const withEmail = validate('form', pixKeyEmailFormSchema);
  web.get('/pix/keys', auth, (c) => pix.keys(c, c.req.query('ok')));
  web.post('/pix/keys', auth, withEmail, (c) => pix.createKey(c, c.req.valid('form').email));
  web.post('/pix/keys/:id/replace', auth, withId, withEmail, (c) =>
    pix.replaceKey(c, c.req.valid('param').id, c.req.valid('form').email),
  );
  web.post('/pix/keys/:id/delete', auth, withId, (c) => pix.deleteKey(c, c.req.valid('param').id));

  // Charge
  web.get('/charges', auth, (c) => charges.show(c, c.req.query()));
  web.post('/charges', auth, validate('form', chargeCreateFormSchema), (c) => charges.create(c, c.req.valid('form')));
  web.post('/charges/:id/pay', auth, withId, withIdempotencyKey, (c) =>
    charges.pay(c, c.req.valid('param').id, c.req.valid('form').idempotencyKey),
  );
  web.post('/charges/:id/cancel', auth, withId, (c) => charges.cancel(c, c.req.valid('param').id));
  web.post('/charges/:id/refund', auth, withId, withIdempotencyKey, (c) =>
    charges.refund(c, c.req.valid('param').id, c.req.valid('form').idempotencyKey),
  );

  // Cards
  web.get('/cards', auth, (c) => cards.show(c, c.req.query('ok')));
  web.post('/cards', auth, (c) => cards.issue(c));
  web.post('/cards/:id/block', auth, withId, (c) => cards.changeStatus(c, c.req.valid('param').id, 'BLOCKED'));
  web.post('/cards/:id/unblock', auth, withId, (c) => cards.changeStatus(c, c.req.valid('param').id, 'ACTIVE'));

  // Agent
  web.get('/summary', auth, validate('query', agentQuerySchema), (c) => {
    const { period, question } = c.req.valid('query');
    return agent.show(c, period, question);
  });

  return web;
}
