# Runbook

How to set up, run, test and debug Članarina on your machine. Commands run from the repository root.

## 1. First-time setup

You need Node 22 (`.nvmrc`), pnpm 12.8.1 (`packageManager` in `package.json`) and Docker.

```bash
nvm use                 # reads .nvmrc (22)
pnpm --version          # should print 12.8.1
pnpm install
cp .env.example .env
```

Three values in `.env` must be set, or the API stops at startup with `Invalid API configuration. …`:

```bash
API_DATABASE_URL=postgresql://gym_api:gym_api@localhost:5432/gym_membership   # already in .env.example
BETTER_AUTH_SECRET=<output of: openssl rand -base64 32>                        # empty in .env.example, at least 32 characters
QR_SECRET_KEY=<output of: openssl rand -base64 32>                             # empty in .env.example, exactly 32 bytes in base64
```

`API_DATABASE_URL` must not be the same login as `DATABASE_URL` (the table owner, used only for migrations and the seed). The `gym_api` login is created by the seed, so the first run also needs a seed:

```bash
pnpm services:up
pnpm --filter db migrate
pnpm --filter db seed
```

## 2. Daily start

```bash
pnpm services:up          # Postgres 5432, Redis 6380, Mailpit 1025/8025
pnpm --filter db migrate  # apply any new migrations
pnpm dev                  # web and API in watch mode
```

| What | URL |
| --- | --- |
| Web app | http://localhost:3000 (sign in at `/login`) |
| API | http://localhost:4000/api/v1 (health: `/api/v1/health`, `/api/v1/health/ready`) |
| Swagger docs (only when `NODE_ENV=development`) | http://localhost:4000/api/docs |
| Mailpit (sign-in codes) | http://localhost:8025 |

Sign in as `owner@demo-gym.test` or `reception@demo-gym.test`. The 6-digit code arrives in Mailpit; it is valid for 10 minutes and 3 tries, and a new code cancels the previous one.

Run one app with `pnpm --filter api dev` or `pnpm --filter web dev`. Stop services with `pnpm services:down` (the data stays in the `pgdata` volume).

## 3. Reset and seed

```bash
pnpm --filter db reset     # asks you to type the database name; --yes skips the question
pnpm --filter db seed      # adds the demo gym only if it doesn't exist yet
```

`reset` drops the `drizzle` and `public` schemas of the database in `DATABASE_URL` (all tables and data), re-grants read access to the `readonly` user, applies every migration and runs the seed (demo gym `demo-gym`, its members, payments and the two staff logins, plus the `gym_api` login). Without a terminal it refuses unless you pass `--yes`.

Both commands are local only: they refuse to run when `DATABASE_URL` (or `API_DATABASE_URL`) does not point at `localhost`, `127.0.0.1` or `::1`.

## 4. Tests

```bash
pnpm lint && pnpm typecheck && pnpm test   # unit tests, no services needed
pnpm test:int                              # integration tests, Docker must be running (Testcontainers)
pnpm --filter api test:int                 # one package only
```

Integration tests start their own throwaway Postgres container (`postgres:17.12-alpine`); they don't touch your local database.

End-to-end tests (Playwright, `apps/e2e`) run against the built apps, so build first:

```bash
pnpm services:up && pnpm --filter db reset && pnpm build && pnpm test:e2e
pnpm --filter e2e exec playwright install chromium   # first time only
```

Playwright starts the built API (`apps/api/dist/main.js`) and `next start` on ports 4000 and 3000, with the rate limits turned off and a random `BETTER_AUTH_SECRET` and `QR_SECRET_KEY`. Locally it reuses servers that are already running on those ports, so stop `pnpm dev` first or you test the dev servers.

| Workflow | When | Runs |
| --- | --- | --- |
| `.github/workflows/ci.yml` | every pull request and push to `main` | format check, lint, typecheck, unit, integration, build, OpenAPI and web types up to date, migrations match the schema, committed migrations unchanged, PR title is a Conventional Commit |
| `.github/workflows/e2e.yml` | push to `main`, and on demand (Actions → "End-to-end" → Run workflow) | migrate, seed, build, Playwright in every language; report and traces uploaded on failure |

## 5. Changing the database or the endpoints

Database: edit the schema in `packages/db/src/schema/`, then generate a new migration and apply it.

```bash
pnpm --filter db generate
pnpm --filter db migrate
```

Never edit, rename or delete a committed migration. CI fails if the schema has changes without a migration, and on pull requests if an existing migration file changed.

Endpoints: after adding or changing a route or its Zod schemas, regenerate the spec and the web types and commit both files.

```bash
pnpm --filter api openapi && pnpm --filter web gen:api
```

CI regenerates `apps/api/openapi.json` and `apps/web/src/lib/api/schema.d.ts` and fails if either differs from what you committed.

## 6. Logs and debugging

```bash
pnpm services:logs    # follow Postgres, Redis and Mailpit logs
```

- API logs come from pino, one line per request in dev (pretty-printed). Set `LOG_LEVEL` in `.env` to `debug` or `trace` for more (`fatal|error|warn|info|debug|trace|silent`). Health checks are not logged. Emails, codes, tokens, cookies and secrets are redacted.
- Every response has an `x-request-id` header, and error bodies look like `{ code, message, details?, requestId }`. Search the API log for that `requestId` to find the request and the logged error. Unknown errors are returned as `INTERNAL_ERROR` without details; the details are only in the log.

## 7. Troubleshooting

**API won't start: `Invalid API configuration. …`** The message names the variable. Usually `BETTER_AUTH_SECRET` is empty or shorter than 32 characters, `QR_SECRET_KEY` is empty or not the output of `openssl rand -base64 32`, `API_DATABASE_URL` is missing, or it is the same login as `DATABASE_URL`. If it says `Refusing to start: the database login "…" can change payments`, `API_DATABASE_URL` points at an owner login; use `gym_api` and run `pnpm --filter db seed` to create it.

**"Too many tries" on the login page.** The API answered 429. The limits, per client unless noted, are:

| Variable | Default | Limit |
| --- | --- | --- |
| `AUTH_CODE_REQUESTS_PER_10_MINUTES` | 5 | code requests per 10 minutes |
| `AUTH_SIGN_INS_PER_10_MINUTES` | 10 | sign-in tries per 10 minutes |
| `AUTH_CODES_PER_EMAIL_PER_HOUR` | 10 | codes per email address per hour |
| `AUTH_CODES_PER_EMAIL_AND_CLIENT_PER_HOUR` | 3 | codes per email address from one client per hour |
| `RATE_LIMIT_PER_MINUTE` | 300 | other requests per client and route per minute |

The counters live in the API's memory, so restarting the API clears them. Raise the values in your local `.env` if you sign in often.

**Port already in use** (3000, 4000, 5432, 6380, 1025, 8025). Find the process with `lsof -i :4000` and stop it. A Postgres installed on your Mac often holds 5432; stop it, or the app talks to the wrong database.

**Colours or Tailwind classes missing, or the `tokens.css` test fails.** `packages/ui/src/tokens.css` is generated from `docs/design-system/tokens.json`. Never edit it by hand; regenerate and commit it:

```bash
pnpm --filter @gym/ui tokens
```

**`apps/web/next-env.d.ts` appeared.** Next generates it on `next dev`, `next build` and `typecheck` (`next typegen`). It is in `apps/web/.gitignore` and `.prettierignore`; leave it and don't commit it.

**E2E sign-ins fail or time out.** A new code cancels the previous one, so tests that sign in as the same email take turns with `oneSignInAtATime` (`apps/e2e/support/email-lock.ts`, a lock folder in the OS temp directory). New tests must sign in through `support/session.ts` or that helper. If a test crashed and left a lock behind, delete `gym-e2e-sign-in-*` in your temp directory. Don't sign in by hand in the browser with the same account while e2e is running.

**`auth-rate-limit-proxy.int.test.ts` fails once.** This integration test is known to be flaky. Rerun just that file before investigating:

```bash
pnpm --filter api exec vitest run --config vitest.int.config.ts test/auth-rate-limit-proxy.int.test.ts
```

If it fails again, it is a real failure.

**`TRUST_PROXY` must stay `0` locally.** Next passes on a visitor's own `X-Forwarded-For` header, so with `TRUST_PROXY=1` and nothing in front of it, anyone can fake their IP and dodge the login limits. With `0` everyone shares one limit, which is fine on your machine. Production needs a load balancer that sets the header and a value chosen for that setup; see `docs/learning/012-web-foundation.md`.

## 8. Not yet

Deploy (staging and production, with migrations), backups with a restore drill, and monitoring (Sentry, uptime) are planned for weeks 7–8 (`docs/plan.md`). Until then there is no deploy workflow, and this runbook covers local development and CI only.
