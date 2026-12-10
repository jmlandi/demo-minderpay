/**
 * What it is: the standalone pages of the sign-in gate: the sign-in screen and the "demo is full" page.
 * Why it exists: these pages are shown before anyone is signed in, so they do not use the app's layout (which needs
 *   the session and the language kit). One dark page with one centred card, in English only.
 * Used by: authRoutes.tsx (sign-in screen) and workspaces/dispatcher.tsx (full page).
 */
import { raw } from 'hono/html';
import type { Child, FC } from 'hono/jsx';
import { Logo } from '../views/components/Logo.tsx';

/** The HTML frame shared by the gate's pages: head, the stylesheets, and one centred card with the logo on top. */
const AuthShell: FC<{ title: string; eyebrow?: string; children?: Child }> = ({ title, eyebrow, children }) => (
  <>
    {raw('<!DOCTYPE html>')}
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{title}</title>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Space+Mono:wght@400;700&display=swap" />
        <link rel="stylesheet" href="/static/styles/tokens.css" />
        <link rel="stylesheet" href="/static/styles/base.css" />
        <link rel="stylesheet" href="/static/styles/components.css" />
        <link rel="stylesheet" href="/static/styles/auth.css" />
      </head>
      <body class="m-auth">
        <main class="m-auth__card">
          <div class="m-auth__brand">
            <Logo />
            {eyebrow ? <p class="m-auth__eyebrow">{eyebrow}</p> : null}
          </div>
          {children}
        </main>
      </body>
    </html>
  </>
);

/**
 * The sign-in screen: what the demo is, how it works, and one button. `refusedByDomain` shows the reason after a
 * sign-in with another domain. `devLogin` (local test mode) swaps the Google button for the test one (POST /auth/dev).
 */
export const SignInPage: FC<{ domain: string; refusedByDomain: boolean; devLogin?: boolean }> = ({
  domain,
  refusedByDomain,
  devLogin = false,
}) => (
  <AuthShell title="Sign in | Minders Pay" eyebrow="MINDERS PAY · INTERNAL DEMO">
    <h1 class="m-auth__title">Test Amplitude, Braze and AirBridge</h1>
    <p class="m-auth__text">
      This is a demo for Amplitude, Braze and AirBridge. Minders Pay is a pretend digital bank: every screen, click, Pix
      and card action creates a real tracking event, so you can watch it arrive in your tools.
    </p>
    <h2 class="m-auth__subtitle">How it works</h2>
    <ol class="m-auth__steps">
      <li>Sign in with your @{domain} Google account.</li>
      <li>Paste your tool keys in the admin panel. They stay in server memory only.</li>
      <li>Open the demo, make a Pix and watch the event on the Live tab.</li>
    </ol>
    {refusedByDomain ? (
      <p class="m-auth__notice" role="alert">
        Use your @{domain} account.
      </p>
    ) : null}
    {devLogin ? (
      <form method="post" action="/auth/dev">
        <button class="m-button m-button--block m-auth__button" type="submit">
          Sign in (local test mode)
        </button>
      </form>
    ) : (
      <a class="m-button m-button--block m-auth__button" href="/auth/start">
        Sign in with Google
      </a>
    )}
    <p class="m-auth__footnote">
      Only @{domain} accounts. Your demo data is private to you and is deleted automatically after a few days without
      use.
    </p>
  </AuthShell>
);

/** Shown when the demo has reached its workspace cap (MAX_WORKSPACES). */
export const FullPage: FC = () => (
  <AuthShell title="Demo full | Minders Pay">
    <h1 class="m-auth__title">The demo is full</h1>
    <p class="m-auth__text">Too many people are testing right now. Try again later.</p>
  </AuthShell>
);
