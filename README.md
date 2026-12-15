# Minders Pay

[![Status: demo](https://img.shields.io/badge/status-demo-8799fb?style=flat-square&labelColor=1c1f24)](#minders-pay)
[![Node.js ≥ 22](https://img.shields.io/badge/node.js-%E2%89%A522-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white&labelColor=1c1f24)](https://nodejs.org/)
[![TypeScript strict](https://img.shields.io/badge/typescript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white&labelColor=1c1f24)](https://www.typescriptlang.org/)
[![Hono](https://img.shields.io/badge/hono-SSR%20%2B%20JSX-E36002?style=flat-square&logo=hono&logoColor=white&labelColor=1c1f24)](https://hono.dev/)
[![Zod](https://img.shields.io/badge/zod-4-3E67B1?style=flat-square&logo=zod&logoColor=white&labelColor=1c1f24)](https://zod.dev/)
[![SQLite](https://img.shields.io/badge/sqlite-better--sqlite3-003B57?style=flat-square&logo=sqlite&logoColor=white&labelColor=1c1f24)](https://github.com/WiseLibs/better-sqlite3)
[![Claude](https://img.shields.io/badge/claude-tool%20use-D97757?style=flat-square&logo=claude&logoColor=white&labelColor=1c1f24)](https://docs.claude.com/en/docs/agents-and-tools/tool-use/overview)
[![Vitest](https://img.shields.io/badge/tested%20with-vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white&labelColor=1c1f24)](https://vitest.dev/)
[![i18n: pt-BR | en](https://img.shields.io/badge/i18n-pt--BR%20%7C%20en-a4f1fb?style=flat-square&labelColor=1c1f24)](#minders-pay)

A **demo** payments app, running locally, to simulate fintech flows:

- **Digital account** (Nubank style): balance with a hide option, statement, Pix, cards.
- **Merchant** (Stone / InfinitePay style): charges via Pix, debit, credit in installments and payment link,
  with fee (MDR) and net amount.
- **MindersPay Agent** (the Statement's "Chat" tab): answers questions about the statement and makes 7/30-day
  or monthly summaries. The numbers always come from the system; the text comes from an AI model (or from demo mode, without an API key).
- **Portuguese or English**: PT | EN button in the header (the API stays in Portuguese).

> Fictional data. Nothing here moves real money.

## How to run (3 commands)

Requirement: Node.js 22 or newer.

```bash
npm install
npm run db:reset && npm run db:seed
npm run dev
```

Open http://localhost:3000 and pick **Marina Duarte** (individual) or **Café Bom Grão** (merchant).

### Configuration (optional)

Copy `.env.example` to `.env`. Every variable is optional: without a `.env`, the app runs with the defaults below.
The values are validated on startup (`src/config/env.ts`), so a wrong value stops the app with a clear message.

| Variable | Default | Accepted values | What it does |
|---|---|---|---|
| `PORT` | `3000` | Positive integer | HTTP port of the local server. Change it to run two instances side by side. |
| `HOST` | `127.0.0.1` | An IP address or host name | Who can reach the app. `127.0.0.1`: this computer only. `0.0.0.0`: **exposes it to your whole network**, where anyone can move demo money, read statements and use your LLM key, because the API has no sign-in. Requests must also use one of these host names: `localhost`, `127.0.0.1`, `[::1]` or this value; others get 403. |
| `DATABASE_PATH` | `./data/app.db` | Any file path | SQLite database file. Created automatically (folder included) the first time it's opened. |
| `WORKSPACES_DIR` | *(empty)* | A folder path | Off when empty: the app uses `DATABASE_PATH` only. With a folder, each user gets their own database file there, created with the demo data on first use. Workspaces unused for 3 days are deleted, or after 1 day when more than 5 exist. |
| `WORKSPACE_SECRET` | *(empty)* | A secret of at least 32 characters | Required when `WORKSPACES_DIR` is set. It keys the file names, so keep it private. Changing it makes existing workspaces unreachable (the sweeper removes them later). Never shown in logs or errors. |
| `MAX_WORKSPACES` | `30` | Positive integer | Most user workspaces at once. A new user past the limit sees the "demo is full" page (503). Existing users are not affected. |
| `GOOGLE_CLIENT_ID` | *(empty)* | Google OAuth client id | Empty = local mode, exactly as before. Set = web mode: Google sign-in, one workspace per user, and `DATABASE_PATH` is not opened. See "Login Google (modo web)". |
| `GOOGLE_CLIENT_SECRET` | *(empty)* | Google OAuth client secret | Required with `GOOGLE_CLIENT_ID`. Never shown in logs or errors. |
| `PUBLIC_URL` | *(empty)* | `https://` or `http://` address | Required with `GOOGLE_CLIENT_ID`. The address people use, without a trailing slash. Its host is allowed by the host check, and an `https://` value turns on the Secure flag for cookies. |
| `DEV_LOGIN_EMAIL` | *(empty)* | An address of `ALLOWED_EMAIL_DOMAIN` | Local test sign-in: `/auth/login` shows a button that signs in as this address, without Google. Only works with `HOST` on a loopback address (`127.0.0.1`, `localhost` or `::1`) and `PUBLIC_URL` on `http://localhost` or `http://127.0.0.1`, and it is refused together with `GOOGLE_CLIENT_ID`. Leave it empty on any public deployment. |
| `ALLOWED_EMAIL_DOMAIN` | `minders.io` | A domain name | Only verified Google accounts of this domain can sign in. Lowercased on load. |
| `AGENT_DAILY_LIMIT` | `30` | Positive integer | Most AI questions (balance summary and chat) per workspace per day, counted in São Paulo time. Used only with `AGENT_MODE=llm`. The count restarts only when the app restarts: a workspace reset or delete does not give a new allowance. |
| `AGENT_MODE` | `mock` | `mock` \| `llm` | `mock`: the agents answer with templates (no API key, no cost). `llm`: the agents use an LLM with tool use (Claude, OpenAI, or both). |
| `ANTHROPIC_API_KEY` | *(empty)* | Your Anthropic API key | Only used with `AGENT_MODE=llm`. Without it (and without `OPENAI_API_KEY`), the app warns on the console and stays in `mock`. |
| `ANTHROPIC_MODEL` | `claude-haiku-5-5` | Any Claude model id | Claude model used by both agents when `AGENT_MODE=llm`. |
| `OPENAI_API_KEY` | *(empty)* | Your OpenAI API key | Only used with `AGENT_MODE=llm`. Alone, it selects OpenAI. With both keys, each balance summary and each new statement chat draws a provider at random (50/50). |
| `OPENAI_MODEL` | `gpt-4.1-mini` | Any OpenAI chat model id | OpenAI model used by both agents when `AGENT_MODE=llm`. |
| `DRY_RUN` | `true` | `true` \| `false` | `true`: no vendor sends anything, even with keys (requests are built and printed). `false`: each vendor with a key sends for real. A vendor with an empty key stays in dry run. |
| `AMPLITUDE_API_KEY` | *(empty)* | Your Amplitude project API key | Empty = that vendor stays in dry run. With a key and `DRY_RUN=false`, analytics events go to Amplitude. |
| `AMPLITUDE_SERVER_ZONE` | `US` | `US` \| `EU` | Data region of your Amplitude project. It must match the project, or events are rejected. |
| `AMPLITUDE_AI_API_KEY` | *(empty)* | Your Amplitude AI key (Agent Analytics) | Optional; empty = use `AMPLITUDE_API_KEY`, so agent events go to the same project as product events (recommended). With either key and `DRY_RUN=false`, agent events go to Amplitude, chat text included (personal data redacted). Otherwise they are printed without text. |
| `ANALYTICS_DEBUG` | `false` | `true` \| `false` | Debug mode for all three vendors. `true`: the Amplitude SDK logs at verbose level, and Braze and AirBridge log each request body and response status. Keys are never logged. |
| `BRAZE_API_KEY` | *(empty)* | Braze REST API key with `users.track` | Empty = dry run: each product event's Braze request is printed, nothing is sent. With a key, events go to Braze as custom events (`external_id` = account id). |
| `BRAZE_REST_ENDPOINT` | `https://rest.iad-01.braze.com` | Your instance's REST endpoint | Must be the REST endpoint of your Braze instance (the dashboard URL does not work). |
| `AIRBRIDGE_API_TOKEN` | *(empty)* | AirBridge API token | Empty = dry run: the request is printed, nothing is sent. With a token, product events go to AirBridge as in-app events. |
| `AIRBRIDGE_APP_NAME` | *(empty)* | Your AirBridge app name | Required with a token: it is part of the endpoint URL. |
| `AIRBRIDGE_PACKAGE_NAME` | `com.minders.pay.demo` | Package name | The demo app's package name that AirBridge attributes events to. |
| `QUOTES_MODE` | `live` | `live` \| `local` | Quote on the welcome page after sign-in. `live`: one quote from the public DummyJSON API (cached 6 hours, with a 800 ms wait and the local quotes as fallback). `local`: the six built-in quotes, no network. |

Common setups:

| Goal | `.env` |
|---|---|
| Demo without cost (default) | *(no `.env` needed)* or `AGENT_MODE=mock` |
| Agents with Claude | `AGENT_MODE=llm` + `ANTHROPIC_API_KEY=your-key` |
| Agents with OpenAI | `AGENT_MODE=llm` + `OPENAI_API_KEY=your-key` |
| Claude and OpenAI, 50/50 | `AGENT_MODE=llm` + both keys |
| Another port / database | `PORT=3100` + `DATABASE_PATH=./data/other.db` |

With `AGENT_MODE=llm`, if a call to the LLM fails or takes longer than 20 s, the agent automatically falls back to template mode.
With both keys, the 50% rate is a constant in code (`OPENAI_SHARE` in `src/agents/llmRouter.ts`): change it there and restart the app. A statement chat keeps the provider it started with for the rest of the conversation.
`.env` is in `.gitignore`: never commit your API key.

On macOS or Linux, run `chmod 600 .env` so only your user can read it.

### Login Google (modo web)

Web mode is for a public demo: only verified Google accounts of `ALLOWED_EMAIL_DOMAIN` can use it, and each person gets their own workspace. It needs `WORKSPACES_DIR` and `WORKSPACE_SECRET` too.

1. In Google Cloud Console, create an OAuth client of type **Web application**.
2. Add the authorized redirect URI: `${PUBLIC_URL}/auth/callback` (for example `https://demo-pay.example.com/auth/callback`).
3. Set the OAuth consent screen user type to **Internal** (only your Google Workspace accounts can sign in).
4. Put the values in `.env`: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PUBLIC_URL`, `WORKSPACES_DIR`, `WORKSPACE_SECRET`.

```
GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-secret
PUBLIC_URL=https://demo-pay.example.com
WORKSPACES_DIR=./data/workspaces
WORKSPACE_SECRET=at-least-32-random-characters-here
```

Sessions live in memory for 12 hours. A restart signs everyone out. Without `GOOGLE_CLIENT_ID`, the app runs in local mode as before.

After sign-in, the browser opens the admin panel at `/admin`. There each person sees the status of their demo, pastes their own Amplitude, Braze and AirBridge keys (masked, never shown again), turns on "Send for real", resets or deletes their demo database, and opens the demo at `/`. Keys live in memory only: they are dropped on sign-out, on delete and on restart.

Two more tabs help with testing. **Live** shows each event of your demo as it happens, within about a second: its name, where it goes (Amplitude, Braze, AirBridge, Amplitude AI) as "Dry run" or "Sent", and its properties. **Guide** explains how to test the three tools with the demo and lists every tracked event with its destinations. The live feed is kept in memory only.

### Testar o modo web localmente

To try web mode on your computer without Google, set these four lines in `.env` (the address is an example; it must end in `ALLOWED_EMAIL_DOMAIN`):

```
DEV_LOGIN_EMAIL=analista@minders.io
PUBLIC_URL=http://localhost:3000
WORKSPACES_DIR=./data/workspaces
WORKSPACE_SECRET=at-least-32-random-characters-here
```

Then run `npm run dev:web` and open `http://localhost:3000/auth/login`. The button "Sign in (local test mode)" signs you in. This test sign-in is refused with `GOOGLE_CLIENT_ID` set, and on any address other than loopback.

## Analytics

The app records page views, clicks, transfers, transactions, card and account actions, and agent usage, without
any vendor autocapture. With the default dry run, each event is printed in the terminal.

- **What is tracked:** [docs/TRACKING_PLAN.md](docs/TRACKING_PLAN.md)
- **Where to change it:** `src/analytics/trackingPlan.ts` (events, click ids, which provider gets what)
- **Add a provider:** one class, one line in the routing table, one line in `analyticsWiring.ts`

## Publicar na web

- Guia passo a passo (VM no Google Cloud, HTTPS automático, login com Google): [docs/DEPLOY.md](docs/DEPLOY.md)
- Scripts e modelo de configuração ficam em `deploy/` (`setup.sh`, `update.sh`, `minderpay.env.example`)
- `GET /healthz` responde `ok` sem login, usado pela VM para checar se o app está no ar

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server, reloading on every change |
| `npm run dev:web` | The same server, for trying web mode with `DEV_LOGIN_EMAIL` (see "Testar o modo web localmente") |
| `npm run build` / `npm start` | Generates `dist/` and runs the compiled version |
| `npm run typecheck` | Checks the TypeScript types |
| `npm test` | Runs the tests (Vitest) |
| `npm run test:coverage` | Runs the tests and measures coverage (report in `coverage/`); fails below the floors in `vitest.config.ts` |
| `npm run db:reset` | Deletes the local database and recreates the tables |
| `npm run db:seed` | Creates 2 customers and 90 days of history: Marina (PF) opens Café Bom Grão (PJ) in month 1 and moves her money to it, so her account is busiest in month 1 and the café's in month 3 |
| `npm run tracking-plan` | Regenerates `docs/TRACKING_PLAN.md` after a change to the events |

## Folder map

```
src/
  routes/        which URLs exist (start here)
  controllers/   receive HTTP → call the service → return JSON (api/) or a page (web/)
  services/      business rules (balance, Pix, fees, charges...)
  repositories/  SQL (interfaces/ = contracts, sqlite/ = implementation)
  domain/        entities and values (Account, Charge, Money, Document...)
  views/         screens in JSX: layouts/, components/, pages/
  agents/        summary and statement chat agents (+ prompts in agents/prompts/)
  i18n/          screen languages (pt-BR and en dictionaries)
  analytics/     tracking plan and providers (Amplitude, Braze, AirBridge)
  database/      connection, migrations, reset, seed and seedHistory (the 90-day story)
  container.ts   where all the pieces are wired together
public/          styles/ (Minders identity) and js/track.js (click tracking)
tests/           unit/ and integration/
docs/            ARCHITECTURE.md, TRACKING_PLAN.md, GLOSSARY.md, DECISIONS.md, api.http
```

## Where to start reading

Follow a real request, for example **sending a Pix**:

1. **Route** — `src/routes/api.routes.ts`, look for `/pix/transfers`: validates the body and the `Idempotency-Key` header.
2. **Controller** — `src/controllers/api/PixApiController.ts`: converts to cents and calls the service.
3. **Service** — `src/services/PixService.ts`: finds the destination by key and asks
   `src/services/LedgerService.ts` to debit and credit in the same transaction.
4. **Repository** — `src/repositories/sqlite/SqliteTransactionRepository.ts`: the SQL that writes to the statement.

Then read:

- `AGENTS.md` — the rules for anyone changing the code (layers, design, git, definition of done).
- `docs/ARCHITECTURE.md` — layers, SOLID, ledger, agent.
- `docs/GLOSSARY.md` — Pix, MDR, settlement, reversal, idempotency...
- `docs/DECISIONS.md` — every choice made and why.
- `docs/api.http` — a ready example of each API endpoint.

## Stack

TypeScript (strict) · Hono + Hono JSX (server-side rendering) · Zod · SQLite (`better-sqlite3`, plain SQL) ·
`@anthropic-ai/sdk` (Claude), `@amplitude/ai` and `@amplitude/analytics-node` (analytics) · Vitest · tsx.
OpenAI, Braze and AirBridge are called with plain `fetch`, without an SDK.
