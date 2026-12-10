/**
 * What it is: the admin screens (Overview, Live, Keys, Database, Guide) and their shared frame, in English only.
 * Why it exists: the analyst who does not code sees the status of their own demo, each event as it flows, and how to
 *   test the three tools, without a terminal. Secrets are never written back into the HTML: the password inputs are
 *   always empty and only a mask is shown.
 * Used by: admin/adminRoutes.tsx.
 */
import { raw } from 'hono/html';
import type { Child, FC } from 'hono/jsx';
import type { AdminKeysView, AdminOverview } from './AdminService.ts';
import {
  DESTINATION_ROUTES,
  TRACKING_PLAN,
  type DestinationName,
  type EventCategory,
} from '../analytics/trackingPlan.ts';
import type { AnalyticsEvent } from '../analytics/IAnalyticsTracker.ts';
import type { VendorStatus } from '../workspaces/WorkspaceAnalytics.ts';
import { Logo } from '../views/components/Logo.tsx';

export type AdminTab = 'visao' | 'ao-vivo' | 'chaves' | 'banco' | 'guia';

const TABS: Array<{ id: AdminTab; label: string; href: string }> = [
  { id: 'visao', label: 'Overview', href: '/admin' },
  { id: 'ao-vivo', label: 'Live', href: '/admin/ao-vivo' },
  { id: 'chaves', label: 'Keys', href: '/admin/chaves' },
  { id: 'banco', label: 'Database', href: '/admin/banco' },
  { id: 'guia', label: 'Guide', href: '/admin/guia' },
];

const STATUS_LABEL: Record<VendorStatus, string> = {
  sem_chave: 'No key',
  simulacao: 'Dry run',
  ativo: 'Active',
};

const TIME_FORMAT = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

/** Shared frame: head, the stylesheets, and the sidebar (wide screens) or top block (phones) with brand, tabs and actions. */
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
                class="m-admin__action m-admin__action--demo"
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open demo (opens in a new tab)"
              >
                Open demo ↗
              </a>
              <p class="m-admin__who">{email}</p>
              <form method="post" action="/auth/logout">
                <button type="submit" class="m-admin__action m-admin__action--signout">
                  Sign out
                </button>
              </form>
            </div>
          </aside>
          <main class="m-admin__main">
            {message ? <p class="m-admin__notice m-admin__notice--ok">{message}</p> : null}
            {error ? <p class="m-admin__notice m-admin__notice--error">{error}</p> : null}
            {children}
          </main>
        </div>
      </body>
    </html>
  </>
);

const Pill: FC<{ status: VendorStatus }> = ({ status }) => (
  <span class={`m-admin__pill m-admin__pill--${status}`}>{STATUS_LABEL[status]}</span>
);

/** The first thing on the overview: what this panel is for, in three steps. */
const IntroPanel: FC = () => (
  <section class="m-admin__panel">
    <h2 class="m-admin__panel-title">Your demo</h2>
    <p class="m-admin__text">
      This panel controls your own copy of the Minders Pay demo. 1) Paste your Amplitude, Braze or AirBridge keys in{' '}
      <a href="/admin/chaves">Keys</a>. 2) Click Open demo and do something, like a Pix. 3) Watch the event arrive in{' '}
      <a href="/admin/ao-vivo">Live</a>.
    </p>
  </section>
);

/** "Overview": the intro, one card per vendor, the send mode, the daily AI cap and the last use. */
export const OverviewPage: FC<{ overview: AdminOverview; dailyLimit: number }> = ({ overview, dailyLimit }) => (
  <>
    <IntroPanel />
    <section class="m-admin__grid" aria-label="Status">
      <article class="m-admin__card">
        <h2 class="m-admin__card-title">Amplitude</h2>
        <Pill status={overview.status.amplitude} />
      </article>
      <article class="m-admin__card">
        <h2 class="m-admin__card-title">Braze</h2>
        <Pill status={overview.status.braze} />
      </article>
      <article class="m-admin__card">
        <h2 class="m-admin__card-title">AirBridge</h2>
        <Pill status={overview.status.airbridge} />
      </article>
      <article class="m-admin__card">
        <h2 class="m-admin__card-title">Sending</h2>
        <p class="m-admin__value">{overview.sendForReal ? 'Send for real' : 'Dry run only'}</p>
      </article>
      <article class="m-admin__card">
        <h2 class="m-admin__card-title">Daily AI limit</h2>
        <p class="m-admin__value">{dailyLimit} calls</p>
      </article>
      <article class="m-admin__card">
        <h2 class="m-admin__card-title">Last used</h2>
        <p class="m-admin__value">
          {overview.lastUsedMs === null ? 'Database not created yet' : TIME_FORMAT.format(new Date(overview.lastUsedMs))}
        </p>
      </article>
      <article class="m-admin__card">
        <h2 class="m-admin__card-title">Recent events</h2>
        <p class="m-admin__value">{overview.recentEvents}</p>
      </article>
    </section>
  </>
);

/** "Live": each event of the workspace as it happens. live.js keeps the list up to date from the stream. */
export const LivePage: FC = () => (
  <>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Live events</h2>
      <p class="m-admin__text">
        Open the demo in another tab and do something, like a Pix. Each event shows up here within 1 second.
      </p>
      <p class="m-admin__text">
        <strong>Dry run:</strong> the event is built and shown, but nothing leaves the server. <strong>Sent:</strong> it
        was really sent to the vendor (only with the key saved and "Send for real" checked).
      </p>
      <div class="m-admin__live-toolbar">
        <label class="m-admin__field">
          <span>Search by name</span>
          <input type="search" id="live-filter-name" autocomplete="off" spellcheck={false} />
        </label>
        <label class="m-admin__field">
          <span>Show</span>
          <select id="live-filter-kind">
            <option value="todos">Everything</option>
            <option value="event">Events</option>
            <option value="ai_turn">AI replies</option>
            <option value="rejected">Rejected</option>
          </select>
        </label>
        <button type="button" class="m-button m-button--ghost m-admin__live-pause" id="live-pause" aria-pressed="false">
          Pause
        </button>
      </div>
      <p class="m-admin__hint" id="live-status" role="status" aria-live="polite">
        Connecting…
      </p>
      <ol class="m-admin__live-list" id="live-list" aria-label="Events"></ol>
    </section>
    <script src="/static/js/live.js" defer></script>
  </>
);

const CATEGORY_LABEL: Record<EventCategory, string> = {
  screen: 'Screen',
  interaction: 'Click',
  account: 'Account',
  transfer: 'Transfer',
  transaction: 'Transaction',
  card: 'Card',
  agent: 'Agent',
};

const VENDOR_LABEL: Record<DestinationName, string> = {
  amplitude: 'Amplitude',
  braze: 'Braze',
  airbridge: 'AirBridge',
};

const DESTINATIONS = Object.keys(DESTINATION_ROUTES) as DestinationName[];

/** "Guide": how to test the three tools with the demo, and which events reach each one (from the tracking plan). */
export const GuidePage: FC = () => (
  <>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">How to test with the demo</h2>
      <ol class="m-admin__steps">
        <li>In Keys, save the keys you have. Without a key, everything stays in dry run.</li>
        <li>Leave "Send for real" unchecked to only see what would be sent, or check it to send for real.</li>
        <li>Open the demo in a new tab (Open demo) and do something, like a Pix.</li>
        <li>Go back to Live: the event shows up with its name, its destinations and the mode of each one.</li>
      </ol>
    </section>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">The destinations</h2>
      <dl class="m-admin__defs">
        <dt>Amplitude</dt>
        <dd>Gets every event: screens, clicks, account, transfers, transactions, cards and agents.</dd>
        <dt>Braze</dt>
        <dd>Gets only what the person did with the account: account, transfers, transactions, cards and agents.</dd>
        <dt>AirBridge</dt>
        <dd>Same group as Braze: only what the person did with the account.</dd>
        <dt>Amplitude AI</dt>
        <dd>
          Gets the agent replies (balance summary and statement chat), shown as "AI reply" rows. It keeps only ids,
          numbers, where the reply came from, and the model and tool names, never the text of the question or the reply.
        </dd>
      </dl>
    </section>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Tracked events</h2>
      <p class="m-admin__text">✓ = the event goes to that destination. — = it does not.</p>
      <div class="m-admin__table-wrap">
        <table class="m-admin__table">
          <thead>
            <tr>
              <th scope="col">Event</th>
              <th scope="col">Group</th>
              <th scope="col">What it is</th>
              {DESTINATIONS.map((name) => (
                <th scope="col">{VENDOR_LABEL[name]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(Object.keys(TRACKING_PLAN) as AnalyticsEvent[]).map((name) => {
              const plan = TRACKING_PLAN[name];
              return (
                <tr>
                  <th scope="row">
                    <code>{name}</code>
                  </th>
                  <td>{CATEGORY_LABEL[plan.category]}</td>
                  <td>{plan.description}</td>
                  {DESTINATIONS.map((destination) => (
                    <td>{DESTINATION_ROUTES[destination].includes(plan.category) ? '✓' : '—'}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  </>
);

/** The secret field: empty input, and a hint with the mask of the current key (never the key itself). */
const SecretField: FC<{ name: string; label: string; mask: string }> = ({ name, label, mask }) => (
  <label class="m-admin__field">
    <span>{label}</span>
    <input type="password" name={name} value="" autocomplete="off" spellcheck={false} />
    <small class="m-admin__hint">{mask ? `Current: ${mask}` : 'No key saved'}</small>
  </label>
);

/** "Keys": the four vendor secrets (masked), the plain settings, the send toggle, and clear-all. */
export const KeysPage: FC<{ keys: AdminKeysView }> = ({ keys }) => (
  <>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Your keys</h2>
      <p class="m-admin__text">
        Keys stay in server memory only: they are gone when you sign out, when the server restarts or when the database is
        deleted. An empty field keeps the current key.
      </p>
      <form method="post" action="/admin/chaves" class="m-admin__form">
        <SecretField name="amplitudeApiKey" label="Amplitude: project key" mask={keys.masked.amplitudeApiKey} />
        <SecretField name="amplitudeAiApiKey" label="Amplitude AI: key" mask={keys.masked.amplitudeAiApiKey} />
        <label class="m-admin__field">
          <span>Amplitude: region</span>
          <select name="amplitudeServerZone">
            <option value="US" selected={keys.amplitudeServerZone === 'US'}>
              US
            </option>
            <option value="EU" selected={keys.amplitudeServerZone === 'EU'}>
              EU
            </option>
          </select>
        </label>
        <SecretField name="brazeApiKey" label="Braze: REST key" mask={keys.masked.brazeApiKey} />
        <label class="m-admin__field">
          <span>Braze: REST endpoint</span>
          <input type="text" name="brazeEndpoint" value={keys.brazeEndpoint} autocomplete="off" />
          <small class="m-admin__hint">Only rest.&lt;region&gt;.braze.com or .braze.eu</small>
        </label>
        <SecretField name="airbridgeApiToken" label="AirBridge: token" mask={keys.masked.airbridgeApiToken} />
        <label class="m-admin__field">
          <span>AirBridge: app name</span>
          <input type="text" name="airbridgeAppName" value={keys.airbridgeAppName} autocomplete="off" />
        </label>
        <label class="m-admin__field">
          <span>AirBridge: package</span>
          <input type="text" name="airbridgePackageName" value={keys.airbridgePackageName} autocomplete="off" />
        </label>
        <label class="m-admin__check">
          <input type="checkbox" name="enviarDeVerdade" value="on" checked={keys.sendForReal} />
          <span>Send for real (unchecked = dry run only)</span>
        </label>
        <button class="m-button m-button--primary" type="submit">
          Save keys
        </button>
      </form>
    </section>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Status</h2>
      <p class="m-admin__text">
        Amplitude <Pill status={keys.status.amplitude} /> Braze <Pill status={keys.status.braze} /> AirBridge{' '}
        <Pill status={keys.status.airbridge} />
      </p>
      <form method="post" action="/admin/chaves/apagar">
        <button class="m-button m-button--ghost" type="submit">
          Delete all keys
        </button>
      </form>
    </section>
  </>
);

/** "Database": reset the demo data, delete the database (with confirmation), clean idle databases now. */
export const DatabasePage: FC<{ lastUsedMs: number | null }> = ({ lastUsedMs }) => (
  <>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Your demo database</h2>
      <p class="m-admin__text">
        {lastUsedMs === null
          ? 'Your database has not been created yet. It is created when you open the demo.'
          : `Last used: ${TIME_FORMAT.format(new Date(lastUsedMs))}.`}
      </p>
      <form method="post" action="/admin/banco/reset">
        <button class="m-button m-button--ghost" type="submit">
          Reset with demo data
        </button>
      </form>
    </section>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Delete my database</h2>
      <p class="m-admin__text">Deletes your data and your keys. Your next visit creates the demo again.</p>
      <form method="post" action="/admin/banco/apagar" class="m-admin__form">
        <label class="m-admin__check">
          <input type="checkbox" name="confirmar" value="sim" />
          <span>I want to delete my database</span>
        </label>
        <button class="m-button m-button--danger" type="submit">
          Delete my database
        </button>
      </form>
    </section>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Clean up idle databases</h2>
      <p class="m-admin__text">
        Removes databases not used for more than 3 days (or 1 day, when there are more than 5 databases). It is the same
        rule as the automatic cleanup.
      </p>
      <form method="post" action="/admin/banco/limpar">
        <button class="m-button m-button--ghost" type="submit">
          Clean up idle databases now
        </button>
      </form>
    </section>
  </>
);
