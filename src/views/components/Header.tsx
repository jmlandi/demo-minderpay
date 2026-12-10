/**
 * What it is: the app's fixed header (logo + screen title + PT | EN language + "Sign out").
 * Why it exists: visual identity on every screen; it has `view-transition-name`
 *   (in the CSS) to "stay still" while the content changes between pages.
 *   The language switch is a form (POST /language) with one button per language: it works without JavaScript
 *   and goes back to the same screen. It also shows on the sign-in screen.
 * Used by: AppLayout.
 */
import { useRequestContext } from 'hono/jsx-renderer';
import { LOCALES } from '../../i18n/locales.ts';
import { useI18n } from '../useI18n.ts';
import { Logo } from './Logo.tsx';

export interface HeaderProps {
  /** Short title of the current screen (e.g., "Statement"). */
  title?: string;
  /** Shows the "Sign out" button when someone is signed in. */
  signedIn?: boolean;
}

/**
 * Where the language button should go back to: the screen itself, if it was opened via GET.
 * Screens shown after a POST with an error (e.g., rejected form) have no address of their own: back to home.
 */
function currentPath(): string {
  try {
    const c = useRequestContext();
    if (c.req.method !== 'GET') return '/';
    const url = new URL(c.req.url);
    return `${url.pathname}${url.search}`;
  } catch {
    return '/';
  }
}

/** Dark header with the logo on the left, and title, language and sign-out on the right. */
export function Header({ title, signedIn }: HeaderProps) {
  const { locale, t } = useI18n();
  return (
    <header class="m-header">
      <a class="m-header__brand" href="/" aria-label={t.header.homeAria} data-track="header_home">
        <Logo />
      </a>
      {title ? <span class="m-header__title">{title}</span> : null}
      <form class="m-header__locale" method="post" action="/language" aria-label={t.header.languageAria}>
        <input type="hidden" name="back" value={currentPath()} />
        {LOCALES.map((option) => (
          <button
            class={`m-header__locale-button${option === locale ? ' m-header__locale-button--active' : ''}`}
            type="submit"
            name="locale"
            value={option}
            lang={option}
            aria-label={t.header.languageNames[option]}
            aria-pressed={option === locale ? 'true' : 'false'}
            data-track="header_language"
          >
            {t.header.languages[option]}
          </button>
        ))}
      </form>
      {signedIn ? (
        <form class="m-header__logout" method="post" action="/sign-out">
          <button class="m-header__logout-button" type="submit" data-track="header_sign_out">
            {t.header.logout}
          </button>
        </form>
      ) : null}
    </header>
  );
}
