# MinderPay: rules for everyone who changes this repo

These rules apply to every person and every agent that writes code, tests, docs or CI for this repo.
Keep changes small, tested and easy to review.

## Team and roles

| Who | Role | Owns |
|---|---|---|
| Builder | Writes production code and tests for its changes | `src/`, `tests/` for its changes |
| Manager | Triage, specs, PR review, docs | `docs/`, `README.md`, specs |
| Security Guard | Read-only security review of every PR | Security notes and findings |
| QA Keeper | Tests, CI, coverage | `.github/workflows/`, coverage gate |
| Docs Keeper | Docs-only PRs | `README.md`, `docs/ARCHITECTURE.md`, `docs/api.http`; never `src/` or `tests/` |
| Triage | Read-only daily GitHub check; routes CI failures, conflicts and review requests; changes nothing | Routing messages only |
| Repo owner (`@jmlandi`) | Decides and merges | Merges into `main`, `CODEOWNERS` |

Only the repo owner merges into `main`.

## Stack and layers

- Node 22, TypeScript in strict mode, Hono with JSX (server-rendered, works without JavaScript).
- Zod validates all input. SQLite through `better-sqlite3`, with plain SQL migrations. Vitest for tests.
- Request flow: Route (Zod) → Controller (no business rules) → Service (rules, no HTTP) → Repository (SQL only) → SQLite.
- Services depend on interfaces. Only `src/container.ts` creates concrete classes.
- Money is stored in integer cents. A balance changes only through the append-only ledger.
- Every money POST requires an `Idempotency-Key` header.

## SOLID and OOP

- One responsibility per class and per file.
- Controllers hold no rules. Services hold rules and never touch HTTP.
- Depend on interfaces (`I...`) and inject them through constructors.
- Entities protect their own rules (for example, an account never goes negative).
- Add behaviour by adding a class, not by adding `if` branches to existing callers.

## Dependencies

- No new dependency without the repo owner's approval in chat. Say so in the PR.
- `npm audit` shows no high or critical issues before merge.
- LangChain is not used.

## Network

- `HOST` stays `127.0.0.1` by default (decision 132).
- A new endpoint that returns personal data or spends an API key needs a Security notes entry in its PR.

## Design system

- Colours, spacing and fonts come only from the variables in `public/styles/tokens.css`.
- Background black `#1c1f24`, text white `#f2f2f2`. Pastel accents are small highlights only; use the `-dark` variants on light backgrounds.
- Fonts: Max Fett for titles, Space Mono for body text.
- Mobile first: a 440px column, dark header, bottom navigation.
- CSS class names use BEM with the `m-` prefix. No inline styles.
- Every list has an empty state. Every step that moves money has a confirmation.

## Languages

- Code, comments, docs, commit messages and PR text: English.
- Screens: pt-BR (default) and en, from typed dictionaries in `src/i18n/`.
- Format money and dates only in `src/views/format.ts`, with `Intl`.

## Comments and docs

- Every file starts with a header comment: **What it is / Why it exists / Used by**.
- One-line JSDoc on every export.
- Inline comments only for a non-obvious reason or a demo shortcut.
- Each behaviour choice gets a line in `docs/DECISIONS.md` (columns: # | Date | Decision | Why), using the next free number.
- Update `docs/ARCHITECTURE.md` whenever the structure changes.

## Personal data and analytics

- Product events carry ids and amounts only. Never send names, CPF, email or phone.
- Personal data (CPF, email, name, phone) never goes into logs, analytics events, agent telemetry, LLM prompts or tool results, error messages, issues or PRs. One exception, for agent telemetry only (decision 160): when a workspace sends for real, the text of the agent conversations (question, reply, tool input and output) goes to Amplitude Agent Analytics.
  - Before it leaves: counterparty names become `Contato N`, entry descriptions are dropped, and email, CPF, CNPJ and Brazilian phone numbers are redacted.
  - Limits: a name that is not in the account's history (the holder's own included), or only part of a name, is not caught. The chat screen tells people not to type personal data.
  - In dry run the text is never sent or printed. Nothing else (logs, product events, the live feed) may carry it.
- Vendors stay in dry run while their key is empty. Never send data to a live service without the repo owner's approval.

## Secrets

- Keys are read at runtime from environment variables (`src/config/env.ts`).
- Never write a key into a file, commit, PR, issue, log or chat message.
- `.env` is never committed. Only `.env.example` (placeholders only) is.
- Ask before writing any value into `.env`.
- Never print or quote `.env` values, even in debug logs.
- If a key is exposed, rotate it at once and tell the repo owner. Removing it from git history is not enough: the repo is public.

## Git

- Never commit on `main`, never push to `main`, never force-push.
- Branch names: `feat/...`, `fix/...`, `chore/...`, `ci/...`, `docs/...`.
- Commit messages follow Conventional Commits: `type(scope): summary`, imperative, under 72 characters.
- Add this trailer to every commit unless the repo owner asks to drop it:
  `Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>`
- Amend or force-push only with the repo owner's approval, and never on a branch others use.

## Pull requests

- Use `.github/pull_request_template.md`.
- Sections: Summary, Behaviour, Decisions, Testing, Not verified, Security notes.
- Testing lists the exact commands and their results.

## Verification

- Before review, run `npm run typecheck`, `npm test` and `npm run build`.
- Coverage must meet the CI threshold (goal: 90%).
- Report failures first, with the output. Never claim work that was not tested.

## Definition of done

- [ ] Typecheck, tests and build are green.
- [ ] Coverage meets the CI threshold (goal: 90%).
- [ ] One test per fix or feature. The test fails before the fix.
- [ ] A line in `docs/DECISIONS.md` when behaviour changes.
- [ ] `docs/ARCHITECTURE.md` is updated when the structure changes.
- [ ] Every new file has the header comment.
- [ ] A PR that changes a screen passes docs/DESIGN_REVIEW.md, with the filled checklist and screenshots in the PR body.
- [ ] Security Guard and Manager have reviewed the PR. Reviews are PR comments: every agent PR is opened with the owner's GitHub account, so GitHub approvals are not possible.
- [ ] The repo owner merges it.
