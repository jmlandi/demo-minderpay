/**
 * What it is: the HTML "skeleton" of every page (head, fonts, CSS, header, <main> and navigation).
 * Why it exists: each page only cares about its own content; the layout is the same for all.
 *   Rendered on the server with Hono JSX: https://hono.dev/docs/guides/jsx
 *   The <html> `lang` follows the chosen language (good for screen readers and automatic translators).
 * Used by: app.ts, via the `jsxRenderer` middleware (pages call `c.render(<Page />, props)`).
 */
import type { Child } from 'hono/jsx';
import type { Screen } from '../../analytics/trackingPlan.ts';
import { BottomNav, type NavKey } from '../components/BottomNav.tsx';
import { Header } from '../components/Header.tsx';
import { useI18n } from '../useI18n.ts';

const GOOGLE_FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Archivo+Black&family=Space+Mono:wght@400;700&display=swap';
const STYLESHEETS = ['tokens', 'base', 'components', 'transitions', 'welcome'];

/** What each page tells the layout. */
export interface PageProps {
  title?: string;
  /** Active item of the bottom bar; without `nav`, the bar doesn't show (e.g., sign-in screen). */
  nav?: NavKey;
  signedIn?: boolean;
  /** Full-screen dark page with no header and no bottom bar (the welcome page). */
  immersive?: boolean;
  /** Sends the browser to `path` after `seconds` (a meta refresh). */
  refreshTo?: { seconds: number; path: string };
}

export interface AppLayoutProps extends PageProps {
  /** Screen name for analytics; app.ts works it out from the path. */
  screen: Screen;
  children?: Child;
}

/** Builds the full page around the content. */
export function AppLayout({ title, nav, signedIn, immersive, refreshTo, screen, children }: AppLayoutProps) {
  const { locale, t } = useI18n();
  const pageTitle = title ? `${title} · ${t.meta.appName}` : t.meta.appName;
  return (
    <html lang={locale} class={immersive ? 'm-html--immersive' : undefined}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content={immersive ? 'dark' : 'light'} />
        {refreshTo ? <meta http-equiv="refresh" content={`${refreshTo.seconds};url=${refreshTo.path}`} /> : null}
        <title>{pageTitle}</title>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
        <link rel="stylesheet" href={GOOGLE_FONTS_URL} />
        {STYLESHEETS.map((name) => (
          <link rel="stylesheet" href={`/static/styles/${name}.css`} />
        ))}
        <script src="/static/js/track.js" defer></script>
        <script src="/static/js/agent.js" defer></script>
      </head>
      <body class={immersive ? 'm-body m-body--immersive' : 'm-body'} data-screen={screen}>
        <div class={`m-app${nav && !immersive ? ' m-app--with-nav' : ''}`}>
          {immersive ? null : <Header title={title} signedIn={signedIn} />}
          <main class="m-main">{children}</main>
          {nav && !immersive ? <BottomNav active={nav} /> : null}
        </div>
      </body>
    </html>
  );
}

/**
 * Teaches TypeScript which "props" `c.render(content, props)` accepts.
 * Docs: https://hono.dev/docs/middleware/builtin/jsx-renderer
 */
declare module 'hono' {
  interface ContextRenderer {
    (content: string | Promise<string>, props?: PageProps): Response | Promise<Response>;
  }
}
