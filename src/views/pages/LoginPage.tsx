/**
 * What it is: the "Sign in as…" screen — pick a seed customer (demo sign-in).
 * Why it exists: real authentication is out of scope; here one click is enough to sign in.
 * Used by: SessionWebController.
 */
import { Chip } from '../components/Chip.tsx';
import { useI18n } from '../useI18n.ts';

export interface LoginOption {
  id: string;
  name: string;
  type: 'PF' | 'PJ';
  maskedDocument: string;
}

export interface LoginPageProps {
  customers: LoginOption[];
  /** Web mode: show the panel link and the sign-out form (POST /auth/logout). */
  webMode?: boolean;
}

/** List of customers, each with a "Sign in" button. */
export function LoginPage({ customers, webMode = false }: LoginPageProps) {
  const { t } = useI18n();
  return (
    <section class="m-login">
      <p class="m-eyebrow">{t.login.eyebrow}</p>
      <h1 class="m-display m-login__title">{t.login.heading}</h1>
      <p class="m-text-muted">{t.login.intro}</p>
      {webMode ? (
        <p class="m-login__account">
          <a href="/admin">{t.login.panel}</a>
          <form method="post" action="/auth/logout">
            <button type="submit">{t.login.signOutAccount}</button>
          </form>
        </p>
      ) : null}
      {customers.length === 0 ? (
        <p class="m-login__empty">
          {t.login.emptyBefore} <code>npm run db:seed</code> {t.login.emptyAfter}
        </p>
      ) : (
        <ul class="m-login__list">
          {customers.map((customer) => (
            <li>
              <form class="m-login__option" method="post" action="/sign-in">
                <input type="hidden" name="customerId" value={customer.id} />
                <button class="m-login__button" type="submit" data-track="sign_in_customer">
                  <span class="m-login__name">{customer.name}</span>
                  <span class="m-login__meta">
                    <Chip tone={customer.type === 'PF' ? 'cyan' : 'lavender'}>
                      {customer.type === 'PF' ? t.login.individual : t.login.merchant}
                    </Chip>
                    {customer.maskedDocument}
                  </span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
