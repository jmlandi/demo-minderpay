# Minders Pay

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

Copy `.env.example` to `.env`. By default the agent runs with `AGENT_MODE=mock` (no API key). To use Claude:

```
AGENT_MODE=llm
ANTHROPIC_API_KEY=your-key
ANTHROPIC_MODEL=claude-haiku-5-5
```

Without a key, or if the call fails, the agent automatically falls back to template mode.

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
