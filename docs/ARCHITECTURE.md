# Minders Pay Architecture

A demo payments app, organized in layers. The core idea: **each layer has a single responsibility**, and
whoever reads the code can follow a request end to end.

> Rules for anyone changing the code: [AGENTS.md](../AGENTS.md).

## Request flow

```
                ┌──────────┐    ┌──────────────┐    ┌───────────┐    ┌──────────────┐    ┌────────┐
  HTTP  ──────▶ │  Route   │──▶ │  Controller  │──▶ │  Service  │──▶ │  Repository  │──▶ │ SQLite │
                │ (routes) │    │ validates    │    │  rules    │    │     SQL      │    │        │
                │          │    │ (Zod)        │    │           │    │              │    │        │
                └──────────┘    └──────────────┘    └───────────┘    └──────────────┘    └────────┘
                                       ▲                  │
                                       │                  ▼
  HTTP  ◀── JSON (API) or JSX page ────┴──── result (domain entities)
```

1. **Route** (`src/routes/`): says which URL calls which method and which validation runs first.
2. **Controller** (`src/controllers/api` and `src/controllers/web`): receives the data already validated by Zod,
   calls the service and returns JSON (API) or renders a JSX page (screens). **No business rules.**
3. **Service** (`src/services/`): the rules ("is there enough balance?", "is the charge pending?"). **Doesn't know HTTP.**
4. **Repository** (`src/repositories/`): the only place with SQL. **No business rules.**
5. **Database**: SQLite via `better-sqlite3`, with migrations in `src/database/migrations/`.

Real example, sending a Pix through the API:

`POST /api/pix/transfers` → `api.routes.ts` (validates body + `Idempotency-Key` header) →
`PixApiController.transfer` → `PixService.transfer` → `LedgerService.record` (debit + credit in the same
SQL transaction) → `SqliteAccountRepository` + `SqliteTransactionRepository` → SQLite.

## MVC

| Letter | Where | What it is |
|---|---|---|
| **M**odel | `src/domain/` + `src/repositories/` | Entities with rules (`Account.debit`, `Charge.markPaid`) and data access |
| **V**iew | `src/views/` | Layout, components and pages in Hono JSX, rendered on the server |
| **C**ontroller | `src/controllers/` | Bridge between HTTP and services (API in JSON, screens in HTML) |

The **services** sit between the Controller and the Model: it's the
[Service Layer](https://martinfowler.com/eaaCatalog/serviceLayer.html) pattern.

## SOLID in practice

| Principle | Where to see it |
|---|---|
| **S** — single responsibility | Controller without rules, Repository without rules, Service without HTTP. E.g.: `ChargeApiController` only passes on to `ChargeService`. |
| **O** — open/closed | Fees by strategy: `src/services/fees/`. New payment method = new `FeeCalculator` class registered in `fees/index.ts`, without touching `ChargeService`. |
| **L** — substitution | The in-memory repositories in `tests/fakes/` fulfill the same interfaces as SQLite; the services work the same with both. |
| **I** — small interfaces | One interface per repository (`ICustomerRepository`, `IChargeRepository`...), only with what's used. |
| **D** — dependency inversion | Services receive **interfaces** in the constructor. Only `src/container.ts` knows the concrete classes. |

## Folder map

```
src/
  server.ts          starts the server (reads .env, runs migrations, builds the app)
  app.ts             creates Hono: static files, JSX layout, routes, error handling
  container.ts       "composition root": repositories → services → controllers (manual injection)
  config/            env.ts (validates .env), fees.ts (fictional fee table)
  domain/            entities, value objects (Money, Document, PixKeyValue), enums, errors
  repositories/      interfaces/ (contracts) and sqlite/ (SQL implementations)
  services/          business rules; fees/ holds the fee strategies; QuoteService caches the welcome page quote
  quotes/            quote sources for the welcome page: DummyJSON (live) or six local quotes (QUOTES_MODE)
  controllers/       api/ (JSON) and web/ (pages)
  routes/            api.routes.ts and web.routes.ts
  validators/        Zod schemas for the API and for the screens' forms
  middlewares/       errorHandler (error → HTTP), session (demo sign-in), locale (language), pageView (analytics), hostGuard (allowed Host names), securityHeaders (CSP and headers) and secureCookies (Secure flag on https)
  auth/              web-mode sign-in: GoogleOidcClient (Google code flow with PKCE, checks the token claims), SessionStore (in-memory sessions), authRoutes (/auth/*), gatedApp (the web-mode app: gate, then the user's workspace), AuthPage (sign-in and full pages)
  views/             layouts/, components/, pages/, format.ts (currency and dates) and useI18n.ts
  i18n/              languages (pt-BR, en): typed dictionaries, error translation
  agents/            agents (summary and statement chat) + LLM clients (Claude, OpenAI, router) + prompts + AgentRunGuard (one LLM run per account at a time, one guard per workspace)
  analytics/         trackingPlan (every event), GovernedTracker (check + routing), one tracker per provider, agent telemetry, analyticsWiring (dry run or live)
  database/          connection, migrations, reset, seed (CLI), seedDemo (the demo data), seedHistory (the 90-day story), files (delete a database and its side files)
  workspaces/        per-user databases: WorkspaceRegistry, WorkspaceSweeper, dispatcher (sends a request to the signed-in user's workspace), workspaceKey (HMAC file names), workspaceApp (setup of one workspace)
public/styles/       tokens.css, base.css, components.css, transitions.css
public/js/track.js   click tracking (the app works without it)
public/js/agent.js   waiting state of the chat and summary: pending bubble, skeleton, locked buttons (the guard works without it)
deploy/              demo VM: setup.sh, update.sh and lib.sh (shared release steps), systemd unit, Caddy template, env example (docs/DEPLOY.md); GET /healthz answers "ok" in both modes
tests/               unit/ (domain and services with fakes) and integration/ (routes with in-memory SQLite)
```

## Money and ledger

- **Money is always integer cents** (`amountCents`). The `Money` value object rejects fractions and negatives.
  Formatting in reais only happens in the View (`views/format.ts`). [Money](https://martinfowler.com/eaaCatalog/money.html) pattern.
- **Only `LedgerService` changes balance.** Each movement updates `accounts.balance_cents` and inserts a line into
  `transactions` inside **one** SQL transaction (`IUnitOfWork` → `db.transaction(...)`,
  [docs](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/api.md#transactionfunction---function)).
- **The ledger is immutable**: there's no UPDATE/DELETE on `transactions` (database triggers refuse them). To correct = to reverse
  (a new `REVERSAL` transaction). The `REVERSED` status is computed at read time.
- **Income/expense kind (`kind`)**: each entry says what it was — income (`INCOME_KINDS`: salary, sale...)
  or expense (`EXPENSE_KINDS`: rent, sale fee...), in `domain/enums.ts`. The screen shows the name from the
  language dictionary; `description` keeps only the free-text detail (item, Pix message).
- **Idempotency**: every POST that moves money requires the `Idempotency-Key` header. The same key returns the same
  result without duplicating ([reference](https://docs.stripe.com/api/idempotent_requests)).

## Balance summary agent

```
BalanceSummaryAgent
  ├── BalanceInsightsService  → ALL the numbers (figures): balance, inflows, outflows, categories...
  ├── ILlmClient              → only the TEXT
  │     ├── RoutedLlmClient      picks one of the below per call (see "Choosing the LLM")
  │     ├── AnthropicLlmClient   Claude with tool use (get_balance, get_period_summary, list_top_transactions)
  │     ├── OpenAiLlmClient      OpenAI with the same tools (openAiChat.ts)
  │     └── MockLlmClient        template; default (AGENT_MODE=mock) and backup on any failure
  └── guardrails              accountId fixed in code, read-only tools, no personal data
                              to the model, at most 4 sentences, 20 s deadline with fallback to the mock
```

The agent's prompt lives in `src/agents/prompts/balance-summary.md`.

## Statement agent (chat)

```
StatementChatAgent   (Statement's "Chat" tab and POST /api/agent/statement-chat)
  ├── IChatRepository          saved conversation (agent_conversations / agent_messages tables)
  ├── StatementToolbox         statement reads via BalanceInsightsService (searchTransactions adds everything up)
  ├── IChatLlmClient           only the TEXT
  │     ├── RoutedChatLlmClient      uses the provider saved on the conversation (see "Choosing the LLM")
  │     ├── AnthropicChatLlmClient   Claude with tool use: search_transactions, get_balance, get_period_summary
  │     ├── OpenAiChatLlmClient      OpenAI with the same tools (openAiChat.ts)
  │     └── MockChatLlmClient        "demo mode": understands simple questions by keywords
  └── guardrails               session account, read-only tools (input validated with Zod),
                               no personal data to the model, at most 5 sentences, deadline + fallback
```

The tool use loop is the same in both agents (`src/agents/anthropicToolLoop.ts`).

### Choosing the LLM (Claude or OpenAI)

```
keys in .env         LlmRouter (llmRouter.ts)               client
ANTHROPIC only  ──►  always anthropic                 ──►  AnthropicLlmClient / AnthropicChatLlmClient
OPENAI only    ──►  always openai                    ──►  OpenAiLlmClient / OpenAiChatLlmClient
both           ──►  draw: random() < OPENAI_SHARE    ──►  one of the above
no key         ──►  mock (MockLlmClient / MockChatLlmClient)
```

- Summary (`RoutedLlmClient`): a new draw on every call.
- Statement chat (`RoutedChatLlmClient`): the draw is saved on the conversation (`agent_conversations.provider`) and reused.
- `OPENAI_SHARE` (0.5) is a constant: change it in `llmRouter.ts` and restart the app.
- OpenAI calls go through `openAiChat.ts` (`fetch`, no SDK) with the same tool guardrails as Claude.
The prompt lives in `src/agents/prompts/statement-chat.md`.
Claude tool use: https://docs.claude.com/en/docs/agents-and-tools/tool-use/overview

## Languages (Portuguese and English)

```
mp_locale cookie ──▶ localeMiddleware ──▶ c.get('i18n') = { locale, t, fmt }
                                              │
              ┌───────────────────────────────┼──────────────────────────────┐
        components (useI18n)        controllers (titles, notices,      agents (locale in the request:
        texts and money/dates       errors by code)                    mock template / language
                                                                       line in the system prompt)
```

- Dictionaries in `src/i18n/messages/`: Portuguese defines the `Messages` type; English must have the same
  keys (`typecheck` flags a missing translation).
- PT | EN button in the header → `POST /language` stores the cookie and goes back to the same screen.
- Errors: the screens translate by the error `code` (`src/i18n/errors.ts`); the API stays in Portuguese.
- Money and dates: `createFormatter(locale)` in `views/format.ts` ("R$ 1.234,56" / "R$1,234.56").

## Screens (SSR)

- Hono JSX renders everything on the server ([docs](https://hono.dev/docs/guides/jsx)); HTML forms work without
  JavaScript, with the **POST → redirect → GET** pattern (reloading the page doesn't repeat the action).
- Demo sign-in by cookie (`middlewares/session.ts`); the screens only access the session's account.
- Page transitions with View Transitions in CSS (`public/styles/transitions.css`), turned off with
  `prefers-reduced-motion`.

### Routes

All URLs, form field names and query values are in English; only the screen text is PT | EN. Paths that are not listed
here answer 404.

| Screen | Routes |
|---|---|
| Sign in, sign out, language | `GET`/`POST /sign-in` · `POST /sign-out` · `POST /language` (`locale`, `back`) |
| Welcome, home | `GET /welcome` · `GET /` |
| Statement | `GET /statement?direction=all\|CREDIT\|DEBIT&page=N` · `GET /statement?tab=chat` · `POST /statement/chat` (`question`) · `POST /statement/chat/new` |
| Summary | `GET /summary?period=7d\|30d\|month&question=` |
| Pix | `GET /pix` · `GET /pix/amount?key=` · `GET /pix/confirm?key=&amount=&description=` · `POST /pix` (`key`, `cents`, `description`, `idempotencyKey`) · `GET /pix/receipt/:id` |
| Pix keys | `GET`/`POST /pix/keys` · `POST /pix/keys/:id/replace` · `POST /pix/keys/:id/delete` |
| Charges | `GET /charges?amount=&method=&installments=&description=` · `POST /charges` · `POST /charges/:id/pay` · `/cancel` · `/refund` |
| Cards | `GET`/`POST /cards` · `POST /cards/:id/block` · `POST /cards/:id/unblock` |
| Click tracking | `POST /events/click` |
| Admin (web mode) | `GET /admin` · `GET /admin/live` · `GET /admin/live/stream` · `GET`/`POST /admin/keys` · `POST /admin/keys/delete` · `GET /admin/database` · `POST /admin/database/reset` · `/delete` · `/cleanup` · `GET /admin/guide` |

The JSON API (`/api/*`), sign-in with Google (`/auth/*`), `/healthz` and `/static/*` are separate and did not change.

## Analytics

The full list of events is in [TRACKING_PLAN.md](TRACKING_PLAN.md), generated from `src/analytics/trackingPlan.ts`.
No vendor autocapture and no vendor script in the browser: the app records every event itself.

```mermaid
flowchart LR
  A[Services: money and account actions] --> G
  B[pageView middleware: screens] --> G
  C[public/js/track.js: clicks] -->|POST /events/click| G
  G[GovernedTracker: checks the tracking plan] -->|all categories| AM[Amplitude]
  G -->|business categories| BR[Braze]
  G -->|business categories| AB[AirBridge]
```

- **One plan.** Each event has a category, a description and a strict Zod schema. The TypeScript types of
  `IAnalyticsTracker.track` come from it, so a wrong property fails `npm run typecheck`.
- **One gate.** `GovernedTracker` validates each event at runtime. A bad one is logged as `analytics_rejected`
  (field names only) and dropped. It never throws, so analytics can't break a payment.
- **One routing table.** `DESTINATION_ROUTES` says which categories each provider gets. Amplitude gets all;
  Braze and AirBridge get no page views or clicks.
- **One class per provider** (`IAnalyticsDestination`): `AmplitudeTracker` (user id = account id),
  `BrazeTracker` (custom event on `/users/track`, `external_id` = account id) and `AirBridgeTracker`
  (in-app event, `externalUserID` = account id). `CompositeTracker` fans out; one failing provider does not stop the others.
- **Sessions.** `ProductSessions` (one per `analyticsWiring`) gives each signed-in account a `session_id` (start time in ms; new at sign-in or after 30 idle minutes, closed at sign-out). `AmplitudeTracker` sends it, `ConsoleTracker` prints it in dry run, and `AmplitudeAgentTelemetry` passes it to the SDK as `browserSessionId`, so product and agent events share one Amplitude session.
- **Dry run.** Without `AMPLITUDE_API_KEY` events are printed (`ConsoleTracker`). Braze and AirBridge print the
  request while their key is empty. `server.ts` builds all of it through `analyticsWiring.ts`.
- **Events after the data is saved.** Services track after the database commit, and a repeated request
  (same Idempotency-Key) records nothing.
- **Privacy.** Ids, amounts and closed lists only. Page views send a screen name, never the URL.
- Agent telemetry stays in Amplitude only.

Each agent turn is also reported through `IAgentTelemetry` (separate from the product events): the question, model calls
with tokens and latency, tool calls with their input and output, the reply, and the fallback reason.
`AmplitudeAgentTelemetry` turns it into Amplitude's `[Agent]` events. **What is sent:** when a workspace sends for real the
content mode is `full`, so the text leaves the app, after `telemetryText.ts` replaces counterparty names with labels and
drops entry descriptions, and the SDK redacts email, CPF, CNPJ and phone numbers (`brazilianPii.ts`). In dry run it is
`metadata_only`, so no text reaches the server log. The admin's live feed never has text. A 👍/👎 on a chat answer becomes
an `[Agent] Score` on that message. The statement agent's `turn` counts every stored message, so it keeps growing after the
context window is full.

Each `AI Response` carries the provider and model that answered: `anthropic` or `openai` per call. A fallback
before the model reports anything uses the provider and model that were asked (the routed client notes them in the
turn recorder), so Claude and OpenAI failures are not mixed up in Amplitude.

Each turn is flushed right away, so the events leave the app without waiting for shutdown. **When sessions close:** a
one-shot summary sends `[Agent] Session End` with its turn (`endsSession`); a chat session closes when the person starts a
new conversation (if the old one had a message), otherwise on the SDK's idle timeout. `server.ts` flushes the AI client on
SIGINT and SIGTERM through `analytics.shutdown()`.

## Per-user workspaces (engine only)

With `WORKSPACES_DIR` set, each user gets their own SQLite file. The file name is the first 32 hex characters of an HMAC-SHA256 of the trimmed, lowercased email, keyed with `WORKSPACE_SECRET` (`workspaces/workspaceKey.ts`), so the name shows nothing about the person. `WorkspaceRegistry` opens each file once and keeps the connection; the first open runs the migrations and seeds the demo data (`workspaceApp.ts`). The file's modification time is its last-used time. `WorkspaceSweeper.ts` runs at start and then hourly, and deletes workspaces idle for more than 3 days, or more than 1 day when more than 5 exist. `dispatcher.tsx` sends a request to the signed-in user's workspace and answers 401 without a user (a browser page gets a 302 to `/auth/login`), or 503 with the "demo is full" page when `MAX_WORKSPACES` is reached. With the folder unset, nothing changes.

### Google sign-in (web mode)

With `GOOGLE_CLIENT_ID` set, `server.ts` builds `gatedApp.ts` instead of the main app and does not open `DATABASE_PATH`. Order of a request: host check, security headers, cookie flag, CSRF check (origin must be `PUBLIC_URL`), static files, `/auth/*`, then the dispatcher, which needs a session.

- `GET /auth/start` makes a state, nonce and PKCE verifier (kept in `SessionStore` for 10 minutes, one use) and redirects to Google.
- `GET /auth/callback` checks the state against the cookie and the stored value, exchanges the code (with the verifier), and checks the claims in `GoogleOidcClient.ts`: issuer, audience, expiry (60 s tolerance), nonce, `email_verified`, `hd` and the email's domain.
- A session lasts 12 hours and is held in memory (at most 500). A restart signs everyone out.
- The ID token is not checked by signature, because it comes straight from Google's token endpoint over TLS (OIDC Core 3.1.3.7).

## Admin panel (`src/admin`, web mode)

`/admin` is the page a signed-in analyst lands on. `adminRoutes.tsx` checks the session (no session: 302 to `/auth/login`), then renders the tabs: overview, live, keys (`/admin/keys`), database (`/admin/database`) and guide. `AdminLayout.tsx` is the frame (sidebar, page header, messages) and `AdminPages.tsx` the content of each tab. `AdminService.ts` does the work for the panel's actions (save keys, clear keys, reset, delete, sweep) on top of the registry and the analytics hub. `keySchemas.ts` validates the keys form: the Braze endpoint must match `https://rest.<zone>.braze.(com|eu)`, the AirBridge app name and package use fixed patterns, and an empty field keeps the current value. Secret fields are password inputs rendered empty; the page shows only a mask. The keys live in `AnalyticsHub` (one `WorkspaceAnalytics` per workspace), never on disk. `onSignOut` drops them, and `WorkspaceRegistry`'s `onDelete` hook drops them on delete. Reset keeps them. The daily AI cap is `DailyQuota` (`src/agents/DailyQuota.ts`), wrapped around the agent clients by `QuotaLlmClient.ts`; it counts only with `AGENT_MODE=llm`. `admin.css` is a full-width dashboard that follows the demo's look: a dark sidebar from 768 px (a top bar below it), a light canvas with white cards on a 12-column grid, and one button system (`m-admin-btn`). `public/js/admin.js` adds the feedback: messages that close (success ones after 6 seconds), a busy state on submit that also stops double submits, and a confirm question for forms with `data-confirm`. Every form works without it. `docs/DESIGN_REVIEW.md` is the checklist for any change to a screen.

Local test sign-in: `POST /auth/dev` (in `authRoutes.tsx`) creates a session for `DEV_LOGIN_EMAIL`. It answers 404 unless the address is loopback and Google is off.

Live feed (`src/live`): `LiveFeed.ts` keeps the last 200 events of each workspace in memory (ids only go up; emptied with the keys). `WorkspaceAnalytics` owns the feed and records each accepted or rejected event (through the `observer` hook of `GovernedTracker`) and each agent turn. `adminRoutes.tsx` serves `/admin/live/stream` as server-sent events, limited by `StreamLimiter.ts` (3 per user, 50 in total), with a 25-second heartbeat that re-checks the sign-in and a 30-minute maximum. `public/js/live.js` renders the rows with textContent only. `/admin/guide` is generated from `TRACKING_PLAN` and `DESTINATION_ROUTES`.

## Prepared for product phase 2 (not implemented)

| Idea | Where it would go |
|---|---|
| **Receivable** (receivables per installment, D+1/D+30, anticipation) | New entity + `ReceivableService`. In `ChargeService.pay`, instead of crediting the gross right away (D+0), create one receivable per installment; a job would settle each one on its date. The fee strategy already varies by installments. |
| **SavingsBox** (savings "little box") | New entity with its own balance; saving/withdrawing would be two atomic entries via `LedgerService` (new types, e.g., `SAVINGS_IN`/`SAVINGS_OUT`). |

Both follow the same path: new migration → entity → repository interface → SQLite implementation →
service → controller → routes → tests.
