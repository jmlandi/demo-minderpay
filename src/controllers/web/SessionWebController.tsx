/**
 * What it is: web controller for "Sign in as…", "Sign out" and the language switch (PT | EN).
 * Why it exists: demo sign-in by cookie (see middlewares/session.ts) and language choice
 *   by cookie (see middlewares/locale.ts). Neither requires being signed in.
 * Used by: routes/web.routes.ts.
 */
import type { Context } from 'hono';
import type { Locale } from '../../i18n/locales.ts';
import { i18nOf, safeReturnPath, saveLocale } from '../../middlewares/locale.ts';
import { endSession, startSession } from '../../middlewares/session.ts';
import type { CustomerService } from '../../services/CustomerService.ts';
import { LoginPage } from '../../views/pages/LoginPage.tsx';

const MAX_LOGIN_OPTIONS = 50;

export class SessionWebController {
  constructor(private readonly customers: CustomerService) {}

  /** GET /entrar — lists the customers (masked document). */
  showLogin(c: Context) {
    const { items } = this.customers.list({ page: 1, limit: MAX_LOGIN_OPTIONS });
    const options = items.map((customer) => ({
      id: customer.id,
      name: customer.name,
      type: customer.type,
      maskedDocument: customer.document.masked(),
    }));
    return c.render(<LoginPage customers={options} />, { title: i18nOf(c).t.login.title });
  }

  /** POST /entrar — checks the customer exists, stores the cookie and goes to home. */
  login(c: Context, customerId: string) {
    this.customers.getById(customerId);
    startSession(c, customerId);
    return c.redirect('/');
  }

  /** POST /sair */
  logout(c: Context) {
    endSession(c);
    return c.redirect('/entrar');
  }

  /** POST /idioma — stores the language and goes back to the same screen (internal paths only). */
  changeLocale(c: Context, locale: Locale, returnPath?: string) {
    saveLocale(c, locale);
    return c.redirect(safeReturnPath(returnPath));
  }
}
