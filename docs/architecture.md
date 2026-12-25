# Architecture · gym-membership

One TypeScript monorepo: a Next.js frontend for all three apps, a NestJS API that owns every rule and all data access, a worker for background jobs, and shared Zod schemas so frontend and backend validate the same way. Product decisions: [plan.md](plan.md). Visual rules: [design-system/README.md](design-system/README.md).

```mermaid
flowchart TB
  subgraph Clients
    O[Owner web app<br/>desktop browser]
    R[Reception<br/>desk PC + USB 2D scanner]
    TV[Entrance TV]
    M[Member PWA<br/>phone, rotating QR]
  end
  W[Next.js web · apps/web]
  A[NestJS API · apps/api<br/>auth, rules, audit, Socket.IO]
  Q[Worker · apps/worker<br/>BullMQ jobs]
  DB[(PostgreSQL · Drizzle)]
  RD[(Redis)]
  MAIL[Resend / Mailpit]
  S3[R2 photos]
  O --> W
  R --> W
  TV --> W
  M --> W
  W -->|REST + WebSocket| A
  A --> DB
  A --> RD
  Q --> RD
  Q --> DB
  Q --> MAIL
  A --> S3
  MCP[MCP server · apps/mcp<br/>phase 3, read-only] --> A
```

## Repository layout

```
gym-membership/
├─ apps/
│  ├─ web/        Next.js 16 (App Router): owner app, reception, member PWA, public pages
│  ├─ api/        NestJS: REST + WebSocket, all business rules, the only thing that touches the database
│  ├─ worker/     NestJS standalone app: BullMQ jobs (reminders, expiry, reports, purges)
│  └─ mcp/        MCP server "Ask your gym" (phase 3), read-only tools over the API
├─ packages/
│  ├─ db/         Drizzle schema, migrations, seed data
│  ├─ shared/     Zod schemas + types for web and api, money/date formatters (bs + en)
│  ├─ ui/         shadcn/ui components themed with the design-system tokens
│  └─ config/     shared ESLint, TypeScript and Tailwind presets
├─ docker/        docker-compose.yml, Dockerfiles, postgres/init.sql
├─ .github/workflows/  ci, deploy-staging, deploy-production
├─ docs/          plan, architecture, design-system, adr/, learning/, RUNBOOK.md
├─ .claude/       Claude Code agents, skills, hooks, settings
├─ .mcp.json      GitHub, Playwright, read-only Postgres MCP servers
└─ CLAUDE.md      rules for the coding agent (+ apps/api and apps/web)
```

Rules: `web` never imports `db`, it uses the client generated from the OpenAPI spec. `api` and `worker` share code only through `packages/*`. Every package exports from one `index.ts`. Packages are scoped `@gym/*`.

## Backend (NestJS)

Feature modules, each with the same three layers:

```mermaid
sequenceDiagram
  participant B as Browser
  participant G as Guard (session + role)
  participant C as Controller
  participant S as Service
  participant R as Repository
  participant D as PostgreSQL
  B->>G: POST /api/v1/payments
  G->>C: allowed (role: reception), RequestContext has orgId
  C->>C: validate body with shared Zod schema
  C->>S: recordPayment(input)
  S->>S: business rules (plan, amount, membership dates)
  S->>R: insert payment + update membership + audit entry (one transaction)
  R->>D: queries filtered by org_id
  D-->>R: rows
  R-->>S: result
  S-->>C: payment
  C-->>B: 201 Created
```

| Module | Owns | Notes |
| --- | --- | --- |
| auth | email codes, sessions, staff login | Better Auth; codes hashed, 10 min, rate-limited |
| orgs | gyms, settings (hours, capacity, grace days, default language) | everything hangs off `org_id` |
| staff | users with roles owner, reception, trainer | invites by email |
| members | profiles, photos, status, registration, activation | `pending` → `active` / `expiring` / `unpaid` / `frozen` |
| plans | plans and prices | soft-delete, old payments keep their plan |
| memberships | start/end, visits left, freezes | "paid until" source of truth |
| payments | records, storno with reason, shifts and shift close | never deleted |
| credentials | QR secrets, cards, key tags | block and reissue; one active per type; QR secrets encrypted ([ADR 0009](adr/0009-check-in-codes-devices-and-entry-rules.md)) |
| checkins | scan handling, rules, overrides, offline sync | hot path, under 300 ms; rules only in `evaluate()` ([ADR 0009](adr/0009-check-in-codes-devices-and-entry-rules.md)) |
| devices | reception PCs, entrance screens, tablets | hashed device tokens in the `gym_device` cookie ([ADR 0009](adr/0009-check-in-codes-devices-and-entry-rules.md)) |
| notifications | email + web push in the recipient's language | queued, never inline |
| reports | dashboard numbers, exports | read-only |
| audit | change log | written by the service in the change's transaction (ADR 0008) |

- **Controller:** HTTP only. Zod validation, role guard, calls the service.
- **Service:** business rules; multi-step changes in one transaction.
- **Repository:** Drizzle queries only, always filtered by `org_id` from the request context.
- **Request context:** `nestjs-cls` holds `orgId`, `userId`, `role` per request and per job ([ADR 0003](adr/0003-request-context-with-nestjs-cls.md)). Before login the gym comes from its slug (`/join?gym=bugojno-fit`), after login from the session, for devices from the device token ([ADR 0002](adr/0002-find-gym-by-slug.md)).
- **Auth and roles:** HTTP-only session cookie; `@Roles(...)` on staff routes; members only reach `/me/*`; devices use a device token (`gym_device` cookie, stored hashed) limited to check-in routes.
- **Errors:** `{ code, message, details }`; codes like `MEMBERSHIP_EXPIRED` are translated by the web app into Bosnian or English. The API never returns UI text.

## API

REST under `/api/v1`, OpenAPI at `/api/docs`, client generated for the web app. Plural nouns, actions as sub-resources, cursor pagination, money in feninga, ISO-8601 UTC dates shown in Europe/Sarajevo.

| Area | Endpoints | Who |
| --- | --- | --- |
| Auth | Better Auth routes under `/api/auth/*` with the email OTP plugin: send code, sign in with code, sign out ([ADR 0004](adr/0004-better-auth-uses-our-users-table.md)) | everyone |
| Registration | `POST /register` · `GET /registrations?status=pending` · `POST /registrations/:id/activate` · `POST /registrations/:id/reject` | public / staff |
| Members | `GET /members?status=&q=` · `POST /members` · `GET/PATCH /members/:id` · `POST /members/:id/freeze` · `POST /members/:id/photo` | staff |
| Plans | `GET /plans` (staff) · `POST /plans` · `PATCH /plans/:id` (owner) | staff / owner |
| Payments | `GET /payments?date=` · `POST /payments` · `POST /payments/:id/storno` · `POST /shifts/close` | staff |
| Credentials | `GET/POST /members/:id/credentials` · `POST /credentials/:id/block` · `POST /members/:id/qr/reissue` · `GET /me/qr-secret` | staff / member |
| Check-in | `POST /checkins/scan` · `POST /checkins/manual` · `POST /checkins/:id/override` · `GET /checkins` · `GET /checkins/screen-code` · `POST /checkins/screen` · `GET /checkins/offline-snapshot` · `POST /checkins/sync` | devices / members / staff |
| Me | `GET /me` · `PATCH /me` (incl. locale) · `GET /me/membership` · `GET /me/payments` · `GET /me/checkins` · `GET /me/qr-secret` · `GET /me/export` · `DELETE /me` | member |
| Reports | `GET /reports/dashboard` · `GET /reports/revenue?from=&to=` · `GET /exports/payments.xlsx` | owner |
| Devices | `GET/POST /devices` · `POST /devices/:id/revoke` · `GET /devices/current` | owner / devices |
| Settings | `GET/PATCH /org` · `GET/POST /staff` | owner |

## Check-in flow

Codes, devices, the decision table and offline sync are decided in [ADR 0009](adr/0009-check-in-codes-devices-and-entry-rules.md). Every path (scanner, manual search, entrance TV, offline sync) ends in `CheckinService.evaluate()`, a pure function; status comes from `memberStatusOn`, computed fresh.

```mermaid
sequenceDiagram
  participant App as Member app
  participant PC as Reception PC
  participant API as API · CheckinService
  participant DB as Database
  participant TV as Entrance TV
  App->>PC: scanner types Q + handle + 8-digit TOTP (or a card / tag code)
  PC->>API: POST /checkins/scan (gym_device cookie, idempotency key)
  API->>DB: find credential, lock member row (for update)
  API->>API: evaluate(): code steps t−1..t+1 · blocked · repeat within 120 s · status + grace days · visits
  API->>DB: save check-in + visit_used history + audit (one transaction, nothing on unknown code or repeat)
  API-->>PC: ok green / warn yellow / denied red / pending teal / repeat
  API-->>TV: socket event checkin.created (first name + colour only)
  Note over PC,API: Denied: staff may POST /checkins/:id/override with a reason → new row with override_of
  Note over App,TV: No scanner: TV shows GET /checkins/screen-code (15 s) → member app POST /checkins/screen (same rules)
  Note over PC,API: Offline: PC looks up results from GET /checkins/offline-snapshot, queues scans in IndexedDB → POST /checkins/sync re-runs evaluate() at each scan time
```

## Background jobs and real-time

Jobs run in the worker via BullMQ; every job is safe to run twice. The worker needs an always-on host.

| Job | When | What |
| --- | --- | --- |
| `membership.recalc-status` | nightly 00:05 and after each payment | active / expiring / unpaid from dates and grace days |
| `reminder.expiry` | daily 10:00 | email + push 3 days before expiry, in the member's language |
| `registration.purge` | daily 03:00 | delete unactivated registrations older than 30 days |
| `email.send` | on demand | codes, welcome, payment confirmation, in the recipient's language |
| `report.shift-close` | when a shift closes | PDF to the owner |
| `report.monthly` | 1st of the month 08:00 | monthly summary |
| `backup.database` | daily 02:00 | encrypted `pg_dump` to R2, 30 days |
| `cleanup.sessions` | hourly | expired sessions and email codes |

Real-time: Socket.IO with one room per gym; `checkin.created` and `registration.created` update reception and the TV within a second; polling every 10 s as fallback.

## Frontend (Next.js)

```
apps/web/src/
├─ app/               English paths, same in both languages
│  ├─ (public)/        /join, /login, /install
│  ├─ (member)/app/    /app, /app/check-in, /app/activity, /app/membership, /app/profile
│  ├─ (reception)/     /reception, /reception/screen, /reception/tablet
│  └─ (owner)/admin/   /admin, /admin/members, /admin/members/[id], /admin/payments, /admin/registrations,
│                      /admin/check-in, /admin/plans, /admin/staff, /admin/settings, /admin/assistant
├─ features/          one folder per domain (members, payments, checkin, registration…)
├─ lib/               generated API client, auth, formatters, i18n
└─ messages/          bs.json + en.json (same keys, both complete)
```

| Concern | Choice |
| --- | --- |
| UI | `@gym/ui` (shadcn/ui + Tailwind) themed with the design-system tokens |
| Server data | TanStack Query over the generated client |
| Forms | React Hook Form + shared Zod schemas |
| Theme | next-themes: system / light / dark, `data-theme` on `<html>` |
| Languages | next-intl, Bosnian (default) + English; `users.locale` → cookie → `Accept-Language` → `bs` |
| Real-time | `useGymEvents()` socket hook |
| Route protection | middleware checks session and role per route group |
| PWA | manifest + Serwist service worker; QR computed on the phone (TOTP), works offline |
| Reception | `useScanner()` on the always-focused scan field; IndexedDB offline queue; fits 1366 × 768 |

## Testing, CI/CD and environments

| Level | Tool | Covers |
| --- | --- | --- |
| Unit | Vitest | status rules, grace days, TOTP, money/date formatting in bs + en, translation keys match |
| Integration | Vitest + Testcontainers | each API module, activation transaction, storno, org isolation |
| End-to-end | Playwright | in bs and en: register → activate → scan; payment → shift close; role protection |
| Accessibility | axe in Playwright | main pages, both themes |
| PWA | Lighthouse CI | installable, offline shell |

```mermaid
flowchart LR
  PR[Pull request] --> CI[lint · typecheck · unit + integration · build · preview]
  CI --> MAIN[Merge to main]
  MAIN --> IMG[Docker images → GHCR] --> STG[migrate + deploy staging] --> E2E[Playwright on staging]
  E2E --> TAG[Tag v*] --> APP{Manual approval} --> PROD[migrate + deploy production] --> SMOKE[smoke test]
  PROD -. rollback .-> PREV[previous image]
```

| Environment | Where | Data |
| --- | --- | --- |
| Local | `docker compose -f docker/docker-compose.yml up -d` (Postgres, Redis, Mailpit) + `pnpm dev` | seed gym, 50 fake members |
| Staging | Vercel preview + Render/Koyeb + Neon branch | seed data only |
| Production | Vercel Pro or Cloudflare + Render/Koyeb always-on + Neon | real data, nightly backups |

Pilot: free tiers with a keep-alive ping every 10 minutes. Secrets in GitHub Environments and host secret stores; `.env.example` lists every variable.

## First two weeks

Goal: a staff member logs in, adds a member and records a payment, locally and in CI, in Bosnian and English.

- [ ] pnpm workspaces, Turborepo, `packages/config` (ESLint, TypeScript, Prettier); keep the existing docker compose and `.env.example`
- [ ] `packages/db`: Drizzle schema for organizations, users, members, plans, memberships, payments, shifts, audit_log; first migration; seed
- [ ] `packages/shared`: Zod schemas for member, plan, payment; money and date formatters (bs + en) with tests
- [ ] `apps/api`: Nest app, request context with org_id, error format, OpenAPI; modules auth, members, plans, payments
- [ ] Better Auth with email codes (Mailpit locally), staff role guard
- [ ] `packages/ui`: Tailwind theme from `docs/design-system/tokens.json`; Button, StatusBadge, TextField, Card
- [ ] `apps/web`: route groups, login, `/admin/members` list + create, member detail with "Record payment", next-intl with `bs.json` + `en.json`, language switch
- [ ] Generated API client + TanStack Query
- [ ] GitHub Actions: lint, typecheck, tests (Testcontainers), build on every PR
- [x] `docs/RUNBOOK.md`
