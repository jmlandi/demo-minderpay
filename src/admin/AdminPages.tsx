/**
 * What it is: the content of the admin screens (Overview, Live, Keys, Database, Guide), in English only. The frame
 *   around them is AdminLayout.tsx.
 * Why it exists: the analyst who does not code sees the status of their own demo, each event as it flows, and how to
 *   test the three tools, without a terminal. Secrets are never written back into the HTML: the password inputs are
 *   always empty and only a mask is shown.
 * Used by: admin/adminRoutes.tsx.
 */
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

const STATUS_LABEL: Record<VendorStatus, string> = {
  no_key: 'No key',
  dry_run: 'Dry run',
  active: 'Active',
};

const VENDOR_LABEL: Record<DestinationName, string> = {
  amplitude: 'Amplitude',
  braze: 'Braze',
  airbridge: 'AirBridge',
};

const DESTINATIONS = Object.keys(DESTINATION_ROUTES) as DestinationName[];

const TIME_FORMAT = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

const Pill: FC<{ status: VendorStatus }> = ({ status }) => (
  <span class={`m-admin__pill m-admin__pill--${status}`}>{STATUS_LABEL[status]}</span>
);

/** The dark card on top of the overview: whether events really leave, and the status of each vendor. */
const SendingHero: FC<{ overview: AdminOverview }> = ({ overview }) => (
  <section class="m-admin__hero" aria-label="Sending">
    <h2 class="m-admin__hero-label">Sending</h2>
    <p class="m-admin__hero-value">{overview.sendForReal ? 'Sending for real' : 'Dry run only'}</p>
    <ul class="m-admin__hero-chips" aria-label="Vendor status">
      {DESTINATIONS.map((vendor) => (
        <li class="m-admin__hero-chip">
          <span>{VENDOR_LABEL[vendor]}</span>
          <Pill status={overview.status[vendor]} />
        </li>
      ))}
    </ul>
  </section>
);

/** One number tile, like the shortcut tiles of the demo. */
const Kpi: FC<{ label: string; value: string }> = ({ label, value }) => (
  <article class="m-admin__kpi m-admin__cell--third">
    <h2 class="m-admin__kpi-label">{label}</h2>
    <p class="m-admin__kpi-value">{value}</p>
  </article>
);

/** What this panel is for, in three steps. */
const IntroCard: FC = () => (
  <section class="m-admin__card m-admin__intro">
    <h2 class="m-admin__card-title">Your demo</h2>
    <p class="m-admin__text">
      This panel controls your own copy of the Minders Pay demo. 1) Paste your Amplitude, Braze or AirBridge keys in{' '}
      <a href="/admin/keys">Keys</a>. 2) Click Open demo and do something, like a Pix. 3) Watch the event arrive in{' '}
      <a href="/admin/live">Live</a>.
    </p>
  </section>
);

/** "Overview": the send mode and vendor status, the daily AI cap, the recent events, the last use, and the intro. */
export const OverviewPage: FC<{ overview: AdminOverview; dailyLimit: number }> = ({ overview, dailyLimit }) => (
  <>
    <SendingHero overview={overview} />
    <Kpi label="Daily AI limit" value={`${dailyLimit} calls`} />
    <Kpi label="Recent events" value={String(overview.recentEvents)} />
    <Kpi
      label="Last used"
      value={
        overview.lastUsedMs === null ? 'Database not created yet' : TIME_FORMAT.format(new Date(overview.lastUsedMs))
      }
    />
    <IntroCard />
  </>
);

/** The row above the live list: search, filter, pause and the connection state. */
const LiveToolbar: FC = () => (
  <div class="m-admin__live-toolbar">
    <label class="m-admin__field">
      <span>Search by name</span>
      <input type="search" id="live-filter-name" autocomplete="off" spellcheck={false} />
    </label>
    <label class="m-admin__field">
      <span>Show</span>
      <select id="live-filter-kind">
        <option value="all">Everything</option>
        <option value="event">Events</option>
        <option value="ai_turn">AI replies</option>
        <option value="rejected">Rejected</option>
      </select>
    </label>
    <button type="button" class="m-admin-btn m-admin-btn--secondary" id="live-pause" aria-pressed="false">
      Pause
    </button>
    <p class="m-admin__conn" id="live-status" role="status" aria-live="polite" data-state="connecting">
      Connecting…
    </p>
  </div>
);

/** "Live": each event of the workspace as it happens. live.js keeps the list up to date from the stream. */
export const LivePage: FC = () => (
  <>
    <section class="m-admin__live">
      <LiveToolbar />
      <p class="m-admin__hint">
        <strong>Dry run:</strong> the event is built and shown, but nothing leaves the server. <strong>Sent:</strong> it
        was really sent to the vendor (only with the key saved and "Send for real" checked).
      </p>
      <ol class="m-admin__live-list" id="live-list" aria-label="Events"></ol>
      {/* Shown by the stylesheet only while the list above is empty. */}
      <div class="m-admin__empty">
        <p class="m-admin__text">No events yet. Open the demo and do something, like a Pix.</p>
        <a
          class="m-admin-btn m-admin-btn--primary"
          href="/"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open demo (opens in a new tab)"
        >
          Open demo ↗
        </a>
      </div>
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

const DESTINATION_CARDS: Array<{ name: string; text: string }> = [
  { name: 'Amplitude', text: 'Gets every event: screens, clicks, account, transfers, transactions, cards and agents.' },
  {
    name: 'Braze',
    text: 'Gets only what the person did with the account: account, transfers, transactions, cards and agents.',
  },
  { name: 'AirBridge', text: 'Same group as Braze: only what the person did with the account.' },
  {
    name: 'Amplitude AI',
    text: 'Gets the agent conversations (balance summary and statement chat), with personal data masked, plus model and tool names and the 👍/👎 votes. The text is sent only with "Send for real" on. The "AI reply" rows in Live never show it.',
  },
];

const EventRow: FC<{ name: AnalyticsEvent }> = ({ name }) => {
  const plan = TRACKING_PLAN[name];
  return (
    <tr>
      <th scope="row">
        <code>{name}</code>
      </th>
      <td>
        <span class="m-admin__tag">{CATEGORY_LABEL[plan.category]}</span>
      </td>
      <td>{plan.description}</td>
      {DESTINATIONS.map((destination) => {
        const sent = DESTINATION_ROUTES[destination].includes(plan.category);
        return <td class={sent ? 'm-admin__yes' : 'm-admin__no'}>{sent ? '✓' : '—'}</td>;
      })}
    </tr>
  );
};

/** The tracked events. The box around the table scrolls, so a phone never scrolls the whole page sideways. */
const EventTable: FC = () => (
  <section class="m-admin__card">
    <h2 class="m-admin__card-title">Tracked events</h2>
    <p class="m-admin__text">✓ = the event goes to that destination. — = it does not.</p>
    <div class="m-admin__table-wrap" role="region" aria-label="Tracked events table" tabindex={0}>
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
          {(Object.keys(TRACKING_PLAN) as AnalyticsEvent[]).map((name) => (
            <EventRow name={name} />
          ))}
        </tbody>
      </table>
    </div>
  </section>
);

/** "Guide": how to test the three tools with the demo, and which events reach each one (from the tracking plan). */
export const GuidePage: FC = () => (
  <>
    <section class="m-admin__card">
      <h2 class="m-admin__card-title">How to test with the demo</h2>
      <ol class="m-admin__steps">
        <li>In Keys, save the keys you have. Without a key, everything stays in dry run.</li>
        <li>Leave "Send for real" unchecked to only see what would be sent, or check it to send for real.</li>
        <li>Open the demo in a new tab (Open demo) and do something, like a Pix.</li>
        <li>Go back to Live: the event shows up with its name, its destinations and the mode of each one.</li>
      </ol>
    </section>
    <section class="m-admin__card">
      <h2 class="m-admin__card-title">Sessions</h2>
      <p class="m-admin__text">
        Every product and agent event of a signed-in account carries Amplitude's session_id. A session starts at sign-in, or
        after 30 idle minutes, and ends at sign-out. Agent conversations ([Agent] Session ID) live inside that product session,
        so one session can hold several agent conversations.
      </p>
    </section>
    {DESTINATION_CARDS.map((card) => (
      <article class="m-admin__card m-admin__destination m-admin__cell--quarter">
        <h2 class="m-admin__card-title">{card.name}</h2>
        <p class="m-admin__text">{card.text}</p>
      </article>
    ))}
    <EventTable />
  </>
);

/** The secret field: empty input, an optional help line, and a hint with the mask of the current key (never the key itself). */
const SecretField: FC<{ name: string; label: string; mask: string; help?: string }> = ({ name, label, mask, help }) => (
  <label class="m-admin__field">
    <span>{label}</span>
    <input type="password" name={name} value="" autocomplete="off" spellcheck={false} />
    {help ? <small class="m-admin__hint">{help}</small> : null}
    <small class="m-admin__hint">{mask ? `Current: ${mask}` : 'No key saved'}</small>
  </label>
);

/** A plain (not secret) setting, shown with its current value. */
const TextField: FC<{ name: string; label: string; value: string; hint?: string }> = ({ name, label, value, hint }) => (
  <label class="m-admin__field">
    <span>{label}</span>
    <input type="text" name={name} value={value} autocomplete="off" />
    {hint ? <small class="m-admin__hint">{hint}</small> : null}
  </label>
);

/** One vendor of the keys form: its name and status on top, then its fields. */
const VendorCard: FC<{ vendor: DestinationName; status: VendorStatus; children?: Child }> = ({
  vendor,
  status,
  children,
}) => (
  <fieldset class="m-admin__card m-admin__vendor">
    <legend class="m-admin__vendor-head">
      <span class="m-admin__card-title">{VENDOR_LABEL[vendor]}</span>
      <Pill status={status} />
    </legend>
    <div class="m-admin__fields">{children}</div>
  </fieldset>
);

const AmplitudeCard: FC<{ keys: AdminKeysView }> = ({ keys }) => (
  <VendorCard vendor="amplitude" status={keys.status.amplitude}>
    <SecretField name="amplitudeApiKey" label="Amplitude: project key" mask={keys.masked.amplitudeApiKey} />
    <SecretField
      name="amplitudeAiApiKey"
      label="Amplitude AI: key"
      mask={keys.masked.amplitudeAiApiKey}
      help="Optional. Leave empty to send agent events to the same project as product events (recommended)."
    />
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
  </VendorCard>
);

/** The form with every key and setting, one card per vendor. The checkbox and the save button sit beside it. */
const KeysForm: FC<{ keys: AdminKeysView }> = ({ keys }) => (
  <form id="keys-form" method="post" action="/admin/keys" class="m-admin__stack m-admin__cell--wide">
    <AmplitudeCard keys={keys} />
    <VendorCard vendor="braze" status={keys.status.braze}>
      <SecretField name="brazeApiKey" label="Braze: REST key" mask={keys.masked.brazeApiKey} />
      <TextField
        name="brazeEndpoint"
        label="Braze: REST endpoint"
        value={keys.brazeEndpoint}
        hint="Only rest.<region>.braze.com or .braze.eu"
      />
    </VendorCard>
    <VendorCard vendor="airbridge" status={keys.status.airbridge}>
      <SecretField name="airbridgeApiToken" label="AirBridge: token" mask={keys.masked.airbridgeApiToken} />
      <TextField name="airbridgeAppName" label="AirBridge: app name" value={keys.airbridgeAppName} />
      <TextField name="airbridgePackageName" label="AirBridge: package" value={keys.airbridgePackageName} />
    </VendorCard>
  </form>
);

/** The send switch, "Save keys" (both belong to the keys form) and "Delete all keys" (its own form). */
const SendingCard: FC<{ sendForReal: boolean }> = ({ sendForReal }) => (
  <div class="m-admin__cell--side m-admin__sticky">
    <section class="m-admin__card m-admin__stack">
      <h2 class="m-admin__card-title">Sending</h2>
      <label class="m-admin__check">
        <input type="checkbox" name="sendForReal" value="on" checked={sendForReal} form="keys-form" />
        <span>Send for real (unchecked = dry run only)</span>
      </label>
      <p class="m-admin__hint">An empty field keeps the current key.</p>
      <button class="m-admin-btn m-admin-btn--primary" type="submit" form="keys-form" data-busy-label="Saving…">
        Save keys
      </button>
      <form
        method="post"
        action="/admin/keys/delete"
        class="m-admin__divided"
        data-confirm="Delete all keys? You will have to paste them again."
      >
        <button class="m-admin-btn m-admin-btn--danger" type="submit" data-busy-label="Deleting…">
          Delete all keys
        </button>
      </form>
    </section>
  </div>
);

/** "Keys": the vendor secrets (masked) and settings on the left, sending and saving on the right. */
export const KeysPage: FC<{ keys: AdminKeysView }> = ({ keys }) => (
  <>
    <KeysForm keys={keys} />
    <SendingCard sendForReal={keys.sendForReal} />
  </>
);

/** One database action: a title, one sentence, and its form with the button at the bottom. */
const ActionCard: FC<{ title: string; text: string; children?: Child }> = ({ title, text, children }) => (
  <section class="m-admin__card m-admin__action-card m-admin__cell--action">
    <h2 class="m-admin__card-title">{title}</h2>
    <p class="m-admin__text">{text}</p>
    {children}
  </section>
);

const DatabaseStatus: FC<{ lastUsedMs: number | null }> = ({ lastUsedMs }) => (
  <p class="m-admin__card m-admin__status-line">
    <span class="m-admin__tag">{lastUsedMs === null ? 'Not created yet' : 'Created'}</span>
    <span>
      {lastUsedMs === null
        ? 'It is created when you open the demo.'
        : `Last used: ${TIME_FORMAT.format(new Date(lastUsedMs))}.`}
    </span>
  </p>
);

const DeleteDatabaseCard: FC = () => (
  <ActionCard title="Delete my database" text="Deletes your data and your keys; your next visit creates the demo again.">
    <form method="post" action="/admin/database/delete" class="m-admin__action-form">
      <label class="m-admin__check">
        <input type="checkbox" name="confirm" value="yes" />
        <span>I want to delete my database</span>
      </label>
      <button class="m-admin-btn m-admin-btn--danger" type="submit" data-busy-label="Deleting…">
        Delete my database
      </button>
    </form>
  </ActionCard>
);

/** "Database": the status, then reset the demo data, delete the database, and clean idle databases now. */
export const DatabasePage: FC<{ lastUsedMs: number | null }> = ({ lastUsedMs }) => (
  <>
    <DatabaseStatus lastUsedMs={lastUsedMs} />
    <ActionCard title="Reset with demo data" text="Starts your demo over with fresh sample data and keeps your keys.">
      <form method="post" action="/admin/database/reset" class="m-admin__action-form">
        <button class="m-admin-btn m-admin-btn--secondary" type="submit" data-busy-label="Resetting…">
          Reset with demo data
        </button>
      </form>
    </ActionCard>
    <DeleteDatabaseCard />
    <ActionCard
      title="Clean up idle databases"
      text="Removes databases idle for more than 3 days (1 day when there are more than 5), like the automatic cleanup."
    >
      <form
        method="post"
        action="/admin/database/cleanup"
        class="m-admin__action-form"
        data-confirm="Clean up idle databases now? Databases that were not used recently are removed."
      >
        <button class="m-admin-btn m-admin-btn--secondary" type="submit" data-busy-label="Cleaning up…">
          Clean up idle databases now
        </button>
      </form>
    </ActionCard>
  </>
);
