/**
 * What it is: "fake login" by cookie — remembers which seed customer is using the app.
 * Why it exists: the screens need to know whose account it is. Real authentication (password, 2FA)
 *   is out of the demo's scope; here it's enough to pick a customer on the "Sign in as…" screen.
 * Used by: routes/web.routes.ts (protects the screens) and SessionWebController (sign in/out).
 */
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Account } from '../domain/entities/Account.ts';
import type { Customer } from '../domain/entities/Customer.ts';
import type { AccountService } from '../services/AccountService.ts';
import type { CustomerService } from '../services/CustomerService.ts';
import { secureCookieFlag } from './secureCookies.ts';

const SESSION_COOKIE = 'mp_customer';
const MAX_ACCOUNTS_PER_LOOKUP = 50;
const ONE_WEEK_SECONDS = 7 * 24 * 60 * 60;

/** What the screens receive: the signed-in customer and their open account. */
export interface WebSession {
  customer: Customer;
  account: Account;
}

/** Hono typing for the web routes: `c.get('session')` comes typed. */
export interface WebEnv {
  Variables: { session: WebSession };
}

/** Stores the chosen customer in the cookie (httpOnly: the page's JavaScript can't read it). */
export function startSession(c: Context, customerId: string): void {
  setCookie(c, SESSION_COOKIE, customerId, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: ONE_WEEK_SECONDS,
    secure: secureCookieFlag(c),
  });
}

/** Deletes the cookie ("Sign out"). */
export function endSession(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: secureCookieFlag(c) });
}

/**
 * Middleware: without a valid session (or a customer without an open account), sends to "Sign in as…".
 * With a session, makes `c.get('session')` available to the web controllers.
 */
export function requireSession(customers: CustomerService, accounts: AccountService): MiddlewareHandler<WebEnv> {
  return async (c, next) => {
    const session = readSession(c, customers, accounts);
    if (!session) {
      endSession(c);
      return c.redirect('/sign-in');
    }
    c.set('session', session);
    await next();
  };
}

/** Middleware for public routes: sets `c.get('session')` when someone is signed in, and never redirects. */
export function optionalSession(customers: CustomerService, accounts: AccountService): MiddlewareHandler<WebEnv> {
  return async (c, next) => {
    const session = readSession(c, customers, accounts);
    if (session) c.set('session', session);
    await next();
  };
}

function readSession(c: Context, customers: CustomerService, accounts: AccountService): WebSession | null {
  const customerId = getCookie(c, SESSION_COOKIE);
  return customerId ? loadSession(customers, accounts, customerId) : null;
}

function loadSession(customers: CustomerService, accounts: AccountService, customerId: string): WebSession | null {
  try {
    const customer = customers.getById(customerId);
    const { items } = accounts.list({ customerId }, { page: 1, limit: MAX_ACCOUNTS_PER_LOOKUP });
    const account = items.find((candidate) => candidate.isOpen());
    return account ? { customer, account } : null;
  } catch {
    return null; // old cookie pointing to a customer that no longer exists
  }
}
