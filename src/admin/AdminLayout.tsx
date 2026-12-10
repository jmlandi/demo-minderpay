/**
 * What it is: the frame of every admin screen: the sidebar (a top bar on phones), the page header, the ok/error
 *   message and the content grid. English only.
 * Why it exists: the five tabs look and behave the same, so each page in AdminPages.tsx only writes its own cards.
 * Used by: admin/adminRoutes.tsx.
 */
import { raw } from 'hono/html';
import type { Child, FC } from 'hono/jsx';
import { Logo } from '../views/components/Logo.tsx';

export type AdminTab = 'overview' | 'live' | 'keys' | 'database' | 'guide';

const TABS: Array<{ id: AdminTab; label: string; href: string }> = [
  { id: 'overview', label: 'Overview', href: '/admin' },
  { id: 'live', label: 'Live', href: '/admin/live' },
  { id: 'keys', label: 'Keys', href: '/admin/keys' },
  { id: 'database', label: 'Database', href: '/admin/database' },
  { id: 'guide', label: 'Guide', href: '/admin/guide' },
];

/** The title and the one sentence at the top of each tab. */
const HEADINGS: Record<AdminTab, { title: string; lead: string }> = {
  overview: { title: 'Overview', lead: 'The status of your own copy of the Minders Pay demo.' },
  live: {
    title: 'Live events',
    lead: 'Open the demo in another tab and do something, like a Pix: each event shows up here within 1 second.',
  },
  keys: {
    title: 'Your keys',
    lead: 'Keys stay in server memory only: they are gone when you sign out, when the server restarts or when the database is deleted.',
  },
  database: { title: 'Your demo database', lead: 'Your own copy of the demo data, kept apart from everyone else.' },
  guide: { title: 'Guide', lead: 'How to test with the demo, and which events reach each tool.' },
};

const Sidebar: FC<{ tab: AdminTab; email: string }> = ({ tab, email }) => (
  <aside class="m-admin__sidebar">
    <div class="m-admin__brand">
      <Logo />
      <p class="m-admin__brand-name">Minders Pay</p>
      <span class="m-admin__brand-tag">Admin</span>
    </div>
    <nav class="m-admin__nav" aria-label="Admin">
      {TABS.map((item) => (
        <a
          href={item.href}
          class={item.id === tab ? 'm-admin__tab m-admin__tab--active' : 'm-admin__tab'}
          aria-current={item.id === tab ? 'page' : undefined}
        >
          {item.label}
        </a>
      ))}
    </nav>
    <div class="m-admin__actions">
      <a
        class="m-admin-btn m-admin-btn--demo"
        href="/"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open demo (opens in a new tab)"
      >
        Open demo ↗
      </a>
      <p class="m-admin__who">{email}</p>
      <form method="post" action="/auth/logout">
        <button type="submit" class="m-admin-btn m-admin-btn--signout" data-busy-label="Signing out…">
          Sign out
        </button>
      </form>
    </div>
  </aside>
);

const PageHeader: FC<{ tab: AdminTab }> = ({ tab }) => (
  <div class="m-admin__page-head">
    <p class="m-admin__eyebrow">{`Admin · ${TABS.find((item) => item.id === tab)?.label ?? ''}`}</p>
    <h1 class="m-admin__title">{HEADINGS[tab].title}</h1>
    <p class="m-admin__lead">{HEADINGS[tab].lead}</p>
  </div>
);

/** An ok or error message. admin.js shows the close button and hides ok messages after a few seconds. */
const Banner: FC<{ kind: 'ok' | 'error'; text: string }> = ({ kind, text }) => (
  <div class={`m-admin__banner m-admin__banner--${kind}`} role={kind === 'ok' ? 'status' : 'alert'} data-banner={kind}>
    <span class="m-admin__banner-icon" aria-hidden="true">
      {kind === 'ok' ? '✓' : '!'}
    </span>
    <p class="m-admin__banner-text">{text}</p>
    <button type="button" class="m-admin-btn m-admin-btn--secondary" data-banner-close="true" hidden>
      Close
    </button>
  </div>
);

/** Shared frame: head, the stylesheets, the sidebar, then the page header, the message and the content grid. */
export const AdminLayout: FC<{ tab: AdminTab; email: string; message?: string; error?: string; children?: Child }> = ({
  tab,
  email,
  message,
  error,
  children,
}) => (
  <>
    {raw('<!DOCTYPE html>')}
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>Admin | Minders Pay</title>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Space+Mono:wght@400;700&display=swap" />
        <link rel="stylesheet" href="/static/styles/tokens.css" />
        <link rel="stylesheet" href="/static/styles/base.css" />
        <link rel="stylesheet" href="/static/styles/components.css" />
        <link rel="stylesheet" href="/static/styles/admin.css" />
      </head>
      <body class="m-admin">
        <div class="m-admin__shell">
          <Sidebar tab={tab} email={email} />
          <main class="m-admin__main">
            <PageHeader tab={tab} />
            {message ? <Banner kind="ok" text={message} /> : null}
            {error ? <Banner kind="error" text={error} /> : null}
            <div class="m-admin__grid">{children}</div>
          </main>
        </div>
        <script src="/static/js/admin.js" defer></script>
      </body>
    </html>
  </>
);
