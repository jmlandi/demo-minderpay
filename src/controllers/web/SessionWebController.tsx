/**
 * What it is: web controller for "Sign in as…", "Sign out" and the language switch (PT | EN).
 * Why it exists: demo sign-in by cookie (see middlewares/session.ts) and language choice
 *   by cookie (see middlewares/locale.ts). Neither requires being signed in.
 * Used by: routes/web.routes.ts.
 */
import type { Context } from 'hono';
import type { IAnalyticsTracker } from '../../analytics/IAnalyticsTracker.ts';
import type { Locale } from '../../i18n/locales.ts';
import { i18nOf, safeReturnPath, saveLocale } from '../../middlewares/locale.ts';
import { endSession, startSession, type WebEnv } from '../../middlewares/session.ts';
import type { AccountService } from '../../services/AccountService.ts';
import type { CustomerService } from '../../services/CustomerService.ts';
import { LoginPage } from '../../views/pages/LoginPage.tsx';

const MAX_LOGIN_OPTIONS = 50;
const MAX_ACCOUNTS_PER_LOOKUP = 50;

export class SessionWebController {
  constructor(
    private readonly customers: CustomerService,
    private readonly accounts: AccountService,
    private readonly analytics: IAnalyticsTracker,
  ) {}

  /** GET /sign-in — lists the customers (masked document). */
  showLogin(c: Context, webMode = false) {
    const { items } = this.customers.list({ page: 1, limit: MAX_LOGIN_OPTIONS });
    const options = items.map((customer) => ({
      id: customer.id,
      name: customer.name,
      type: customer.type,
      maskedDocument: customer.document.masked(),
    }));
    return c.render(<LoginPage customers={options} webMode={webMode} />, { title: i18nOf(c).t.login.title });
  }

  /** POST /sign-in — checks the customer exists, stores the cookie and goes to the welcome page. */
  login(c: Context, customerId: string) {
    this.customers.getById(customerId);
    startSession(c, customerId);
    const { items } = this.accounts.list({ customerId }, { page: 1, limit: MAX_ACCOUNTS_PER_LOOKUP });
    const account = items.find((candidate) => candidate.isOpen());
    if (account) this.analytics.track('signed_in', { accountId: account.id });
    return c.redirect('/welcome');
  }

  /** POST /sign-out */
  logout(c: Context<WebEnv>) {
    const accountId = c.get('session')?.account.id;
    if (accountId) this.analytics.track('signed_out', { accountId });
    endSession(c);
    return c.redirect('/sign-in');
  }

  /** POST /language — stores the language and goes back to the same screen (internal paths only). */
  changeLocale(c: Context<WebEnv>, locale: Locale, returnPath?: string) {
    if (locale !== i18nOf(c).locale) {
      this.analytics.track('language_changed', { locale, accountId: c.get('session')?.account.id });
    }
    saveLocale(c, locale);
    return c.redirect(safeReturnPath(returnPath));
  }
}
