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
  or monthly summaries. The numbers always come from the system; the text comes from Claude (or from demo mode, without an API key).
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
| `DATABASE_PATH` | `./data/app.db` | Any file path | SQLite database file. Created automatically (folder included) the first time it's opened. |
| `AGENT_MODE` | `mock` | `mock` \| `llm` | `mock`: the agents answer with templates (no API key, no cost). `llm`: the agents use Claude with tool use. |
| `ANTHROPIC_API_KEY` | *(empty)* | Your Anthropic API key | Only used with `AGENT_MODE=llm`. Without it, the app warns on the console and stays in `mock`. |
| `ANTHROPIC_MODEL` | `claude-haiku-5-5` | Any Claude model id | Model used by both agents (balance summary and statement chat) when `AGENT_MODE=llm`. |
| `AMPLITUDE_API_KEY` | *(empty)* | Your Amplitude project API key | Empty = dry run: analytics events and agent telemetry are built and printed, nothing is sent. With a key, they go to Amplitude. |
| `AMPLITUDE_SERVER_ZONE` | `US` | `US` \| `EU` | Data region of your Amplitude project. It must match the project, or events are rejected. |
| `BRAZE_API_KEY` | *(empty)* | Braze REST API key with `users.track` | Empty = dry run: each product event's Braze request is printed, nothing is sent. With a key, events go to Braze as custom events (`external_id` = account id). |
| `BRAZE_REST_ENDPOINT` | `https://rest.iad-01.braze.com` | Your instance's REST endpoint | Must be the REST endpoint of your Braze instance (the dashboard URL does not work). |
| `AIRBRIDGE_API_TOKEN` | *(empty)* | AirBridge API token | Empty = dry run: the request is printed, nothing is sent. With a token, product events go to AirBridge as in-app events. |
| `AIRBRIDGE_APP_NAME` | *(empty)* | Your AirBridge app name | Required with a token: it is part of the endpoint URL. |
| `AIRBRIDGE_PACKAGE_NAME` | `com.minders.pay.demo` | Package name | The demo app's package name that AirBridge attributes events to. |

Common setups:

| Goal | `.env` |
|---|---|
| Demo without cost (default) | *(no `.env` needed)* or `AGENT_MODE=mock` |
| Agents with Claude | `AGENT_MODE=llm` + `ANTHROPIC_API_KEY=your-key` |
| Another port / database | `PORT=3100` + `DATABASE_PATH=./data/other.db` |

With `AGENT_MODE=llm`, if a call to Claude fails or takes longer than 20 s, the agent automatically falls back to template mode.
`.env` is in `.gitignore`: never commit your API key.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server, reloading on every change |
| `npm run build` / `npm start` | Generates `dist/` and runs the compiled version |
| `npm run typecheck` | Checks the TypeScript types |
| `npm test` | Runs the tests (Vitest) |
| `npm run db:reset` | Deletes the local database and recreates the tables |
| `npm run db:seed` | Creates 2 customers with ~60 entries over 60 days each |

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
  analytics/     product events (on the console for now)
  database/      connection, migrations, reset and seed
  container.ts   where all the pieces are wired together
public/styles/   CSS of the Minders identity
tests/           unit/ and integration/
docs/            ARCHITECTURE.md, GLOSSARY.md, DECISIONS.md, api.http
```

## Where to start reading

Follow a real request, for example **sending a Pix**:

1. **Route** — `src/routes/api.routes.ts`, look for `/pix/transfers`: validates the body and the `Idempotency-Key` header.
2. **Controller** — `src/controllers/api/PixApiController.ts`: converts to cents and calls the service.
3. **Service** — `src/services/PixService.ts`: finds the destination by key and asks
   `src/services/LedgerService.ts` to debit and credit in the same transaction.
4. **Repository** — `src/repositories/sqlite/SqliteTransactionRepository.ts`: the SQL that writes to the statement.

Then read:

- `docs/ARCHITECTURE.md` — layers, SOLID, ledger, agent.
- `docs/GLOSSARY.md` — Pix, MDR, settlement, reversal, idempotency...
- `docs/DECISIONS.md` — every choice made and why.
- `docs/api.http` — a ready example of each API endpoint.

## Stack

TypeScript (strict) · Hono + Hono JSX (server-side rendering) · Zod · SQLite (`better-sqlite3`, plain SQL) ·
`@anthropic-ai/sdk` · Vitest · tsx.
