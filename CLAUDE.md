# gym-membership (brand: Članarina)

Membership, payment and check-in app for small gyms, starting in Bosnia and Herzegovina. Three surfaces in one Next.js app (owner web app, reception on a desk PC, member PWA) backed by one NestJS API.

Reference docs in this repo (read the relevant one before a big change):
- `docs/plan.md` product decisions, features, database, build plan
- `docs/architecture.md` modules, API, check-in flow, jobs, frontend, testing, CI/CD
- `docs/design-system/README.md` + `tokens.json` colours, type, spacing, components, copy rules (bs + en)
- `docs/adr/` decisions and why; `docs/learning/` explanations with diagrams
- Visual mockups (design A, for the developer; not readable by the agent): https://claude.ai/artifact/BVjiJS5cwzu7AEchhBRNC3

## Repository
- `apps/web` Next.js 16 App Router. See `apps/web/CLAUDE.md`.
- `apps/api` NestJS REST + Socket.IO. See `apps/api/CLAUDE.md`.
- `apps/worker` NestJS standalone app running BullMQ jobs.
- `apps/mcp` MCP server "Ask your gym" (phase 3, read-only tools).
- `packages/db` Drizzle schema, migrations, seed. `packages/shared` Zod schemas, types, formatters. `packages/ui` shadcn/ui themed with design-system tokens. `packages/config` ESLint/TS/Tailwind presets.
- Packages are scoped `@gym/*` (`@gym/db`, `@gym/shared`, `@gym/ui`, `@gym/config`). Local database name: `gym_membership`.

Boundaries: `web` never imports `db`; it uses the generated API client. `api` and `worker` share code only through `packages/*`. Import a package only from its `index.ts`.

## Commands
- `pnpm services:up` (`docker compose -f docker/docker-compose.yml up -d --wait`) starts Postgres (5432), Redis (host port 6380), Mailpit (SMTP 1025, http://localhost:8025); `pnpm services:down` · `pnpm services:logs`. The compose file and `.env.example` already exist, extend them rather than replacing them
- `pnpm dev` runs all apps · `pnpm --filter api dev` runs one
- `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm test:int` (real Postgres via Testcontainers, needs Docker) · `pnpm test:e2e`
- `pnpm --filter db generate` creates a migration from schema changes · `pnpm --filter db migrate` applies it · `pnpm --filter db seed` adds the English demo gym (local only) · `pnpm --filter db reset` wipes the local database, migrates and seeds
- `pnpm --filter api openapi && pnpm --filter web gen:api` regenerates the API client after changing endpoints

## Rules that must never be broken
1. **Every database query is scoped by `org_id`** (multi-gym). Repositories get it from the request context, never from request input.
2. **Money is an integer in feninga** (`5000` = 50,00 KM). No floats for money anywhere.
3. **Payments are never deleted.** Corrections are a storno with a reason. Memberships keep a history table.
4. **Every create/update/storno is audited in the same transaction** as the change, with `AuditLog.record(tx, …)` (ADR 0008).
5. **Entry rules live only in `CheckinService.evaluate()`.** Scanner, TV-screen and offline-sync paths all call it.
6. **Validation uses the shared Zod schemas** from `packages/shared` on both frontend and backend.
7. **Never edit an applied migration.** Change the schema and generate a new one.
8. **No secrets in code or logs.** Config comes from env vars listed in `.env.example`. Never read or print `.env`.
9. Dates are stored in UTC and shown in `Europe/Sarajevo`.

## Naming: English in code, many languages in the app
- **Everything in code is English:** repo (`gym-membership`), packages, folders, files, routes (`/admin/members`, `/join`), database tables and columns, API paths, error codes, variables, test names, test data, fixtures, seed data, commit messages.
- **No Bosnian (or any other UI language) in code.** User-facing text lives only in `apps/web/messages/<locale>.json` and the per-locale email/PDF templates; locale formats live only in `LOCALE_FORMATS` (`packages/shared`). Sample names, plan names and reasons in tests and seeds are English (`'Monthly'`, `'Duplicate entry'`).
- **Brand:** the product is called "Članarina" in Bosnian. English UI may show "Članarina" with the tagline "Gym membership & check-in". Brand strings live in the translation files like any other text, never hard-coded.

## Languages: Bosnian and English today, more later
- The app supports a list of languages, `LOCALES` in `packages/shared`. Today that is Bosnian (`bs`, the default) and English (`en`); more will be added. **Never assume exactly two languages:** no `locale === 'bs' ? … : …` branches, no two-column copy tables in code. Per-locale behaviour goes in a `Record<Locale, …>` so TypeScript fails until every locale is covered.
- Adding a language means: add it to `LOCALES`, fill its entry in `LOCALE_FORMATS`, add `messages/<locale>.json` and the email/PDF templates, and generate the migration for the `locale` enum.
- Every UI string lives in `apps/web/messages/<locale>.json` under the same key in every file. **A change that adds or edits a key updates every locale file.** A key missing from any file fails CI.
- Keys are English and describe meaning, grouped by feature: `payments.recordPayment`, `checkin.denied.unpaid`.
- The language comes from the user's saved preference (`users.locale`), then a cookie, then the browser's `Accept-Language`, then `bs`. Members and staff can switch language in their profile; the owner sets the gym's default.
- Emails, push notifications and PDF reports use the recipient's language.
- API error codes are language-neutral (`MEMBERSHIP_EXPIRED`); the web app translates them. The API never returns UI text.
- Formats come from the locale, through the formatters in `packages/shared` (`LOCALE_FORMATS`): money is always KM (`bs`: `7.450,00 KM`, `en`: `KM 7,450.00`), dates `bs`: `1. 12. 2026.`, `en`: `1 Dec 2026`, 24-hour time in every language.
- Tone: Bosnian addresses members with "ti" and staff screens stay neutral; English uses plain "you". Buttons are verbs in both ("Evidentiraj uplatu" / "Record payment").
- Screenshots in reviews cover every supported language for new screens.

## Git: branch, commit and push; the developer merges
- **Start every task on a new branch from an up-to-date `main`:** `git switch main && git pull --ff-only`, then `git switch -c <type>/<short-name>` (`feat/payments-storno`, `docs/install-flow`). Run them as separate commands; the guard hook checks the current branch.
- **Commit and push only on that branch**, after `pnpm lint && pnpm typecheck && pnpm test` pass for the affected packages: `git push -u origin <branch>`. Small commits, one logical change each, staged by file name (no `git add -A`). Never commit `.env` files or unrelated untracked files.
- **No AI attribution anywhere:** no `Co-Authored-By` trailer, no "Generated with" line, no Claude mention in commit messages, branch names or PR text. Commits are the developer's.
- **The developer opens the pull request, reviews and merges.** Never commit or push to `main`, and never run `git merge`, `git rebase`, `git reset`, force pushes, `--no-verify` or branch deletions. `.claude/hooks/protect-git.sh` blocks these.
- At the end of every task, say which branch was pushed and list its commits. Commit messages use Conventional Commits, in English:
  ```
  feat(payments): add storno with required reason

  - keep the original payment and mark it stornoed
  - store reason and staff member in the audit log
  - add integration tests for org isolation and double storno
  ```
  Types: feat, fix, refactor, test, docs, chore, perf, build, ci. Scope = module or app.

## Code style: no comments
- Don't write comments in code. Make the code explain itself: clear names, small functions, types that describe the data.
- Don't add TODOs, commented-out code or JSDoc blocks. If something is unfinished or a decision needs explaining, say it in your reply (or propose an ADR in `docs/`), not in the code.
- Existing comments that someone else wrote stay unless they're wrong.

## Think like a senior engineer
- Understand before changing: read the surrounding code, the callers and the tests first. Find the existing pattern and follow it.
- Choose the simplest solution that is correct, secure and easy to change. No speculative abstractions, no new library when the stack already covers it.
- Think about failure: invalid input, empty states, concurrency (two receptionists, double clicks), network loss, partial failures. Use transactions and idempotency where money or entry is involved.
- Keep changes small and focused on the task. Don't reformat or refactor unrelated code; mention it as a suggestion instead.
- Name trade-offs. When there are real options, briefly list them with your recommendation before building.
- Performance where it matters: check-in under 300 ms, no N+1 queries, indexes for new filters.
- Push back when a request conflicts with these rules or seems wrong, and explain why.

## Explain what you built (the developer reviews every PR and is learning backend)
After every backend task (API module, database change, auth, jobs, real-time, deploy, CI), explain what you built the way a senior explains it to a junior developer:

1. **One-sentence summary** of what the code does and why it exists.
2. **At least one Mermaid diagram** that fits the topic:
   - request flow through the layers → `sequenceDiagram` (browser → controller → service → repository → database)
   - new or changed tables → `erDiagram`
   - rules and decisions (status, check-in, grace days) → `flowchart`
   - lifecycles (membership, registration, payment) → `stateDiagram-v2`
   - jobs, queues, sockets, deploy → `flowchart LR`
3. **Walk through the code** in the order a request runs, naming the files and the key functions.
4. **Why this way:** the pattern used, the alternative you didn't choose, and the trade-off.
5. **What could go wrong** (and which test covers it).
6. **One small exercise** the developer can do alone to check they understood (e.g. "add a `notes` field to plans end to end").

Save the same explanation as `docs/learning/NNN-<topic>.md` (numbered, English) so GitHub renders the diagrams. Keep it short: a page, not a chapter. Use plain words and explain every term the first time it appears (DTO, transaction, idempotent, guard…). For frontend-only tasks a diagram is optional.

## How we work
- Claude builds the features end to end as a senior engineer; the developer reviews and merges every pull request.
- Start bigger tasks in plan mode and wait for approval before editing.
- Small changes: one module or one screen per task.
- Write tests first for anything touching money, membership status, check-in rules or permissions.
- Before saying a task is done: `pnpm lint && pnpm typecheck && pnpm test` pass for the affected packages. Then push the branch and give the explanation (above) plus a PR description: what changed and why, what to look at closely, how to test it.
- Use the `new-api-module` skill for new API modules, the `security-reviewer` agent before handing over any change that touches the API, and the `ui-reviewer` agent for new screens.
- If something in these rules seems wrong for a task, stop and ask instead of working around it.
