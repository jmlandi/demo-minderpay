/**
 * What it is: the standalone pages of the sign-in gate: the sign-in screen and the "demo is full" page.
 * Why it exists: these pages are shown before anyone is signed in, so they do not use the app's layout (which needs
 *   the session and the language kit). They use the same stylesheets and the dark Minders look.
 * Used by: authRoutes.tsx (sign-in screen) and workspaces/dispatcher.tsx (full page).
 */
import { raw } from 'hono/html';
import type { Child, FC } from 'hono/jsx';

/** The HTML frame shared by the gate's pages: head, the Minders stylesheets, one centred column. */
const AuthShell: FC<{ title: string; children?: Child }> = ({ title, children }) => (
  <>
    {raw('<!DOCTYPE html>')}
    <html lang="pt-BR">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{title}</title>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Space+Mono:wght@400;700&display=swap" />
        <link rel="stylesheet" href="/static/styles/tokens.css" />
        <link rel="stylesheet" href="/static/styles/base.css" />
        <link rel="stylesheet" href="/static/styles/components.css" />
      </head>
      <body class="m-body">
        <main class="m-app m-login">{children}</main>
      </body>
    </html>
  </>
);

/**
 * The sign-in screen: one button. `refusedByDomain` shows the reason after a sign-in with another domain.
 * `devLogin` (local test mode) swaps the Google button for the test sign-in button (POST /auth/dev).
 */
export const SignInPage: FC<{ domain: string; refusedByDomain: boolean; devLogin?: boolean }> = ({
  domain,
  refusedByDomain,
  devLogin = false,
}) => (
  <AuthShell title="Entrar | Minders Pay">
    <h1 class="m-page-title">Minders Pay</h1>
    {refusedByDomain ? <p class="m-notice">Use sua conta @{domain}</p> : null}
    {devLogin ? (
      <form method="post" action="/auth/dev">
        <button class="m-button m-button--primary m-button--block" type="submit">
          Entrar (modo teste local)
        </button>
      </form>
    ) : (
      <a class="m-button m-button--primary m-button--block" href="/auth/start">
        Entrar com Google
      </a>
    )}
  </AuthShell>
);

/** Shown when the demo has reached its workspace cap (MAX_WORKSPACES). */
export const FullPage: FC = () => (
  <AuthShell title="Demo cheia | Minders Pay">
    <h1 class="m-page-title">Minders Pay</h1>
    <p class="m-notice">A demo está cheia agora. Tente de novo mais tarde.</p>
  </AuthShell>
);
