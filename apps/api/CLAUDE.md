# apps/api (NestJS)

## Module layout
Each feature is a module in `src/modules/<name>/`:
```
<name>.module.ts
<name>.controller.ts     HTTP only: @Body(zodPipe(schema)), @Roles guard, call the service
<name>.service.ts        business rules; multi-step changes in db.transaction()
<name>.repository.ts     Drizzle queries only, always .where(eq(table.orgId, ctx.orgId))
<name>.service.test.ts   unit tests next to the code
test/<name>.int.test.ts  integration test against real Postgres (Testcontainers)
```
Shared building blocks live in `src/`: `audit/` (`AuditLog.record(tx, …)`, ADR 0008), `config/` (env validated at startup), `context/RequestContext`, `database/` (`DATABASE` token), `errors/` (`AppError`, the global filter, Postgres error mapping), `validation/zod.ts` (`zodPipe`, `ApiZodBody`, `ApiZodQuery`, `ApiZodResponse`), `logging/`, `health/`.
Planned modules: auth, orgs, staff, members, plans, memberships, payments, credentials, checkins, devices, notifications, reports, audit. Look in `src/modules/` for the ones that exist so far. Create new ones with the `new-api-module` skill.

## Conventions
- **Every constructor parameter has an explicit `@Inject(Token)`**, e.g. `constructor(@Inject(PlansRepository) private readonly plans: PlansRepository)`. We don't emit decorator metadata (ADR 0006), so Nest can't guess types; a missing `@Inject` fails at startup and in the integration tests.
- Routes: `/api/v1/<plural-noun>`, actions as sub-resources (`POST /payments/:id/storno`). Cursor pagination `?cursor=&limit=50` answering `{ items, nextCursor }`: the cursor holds the id of the last row (never names or other personal data; the query looks up its sort position, scoped to the gym), written with `encodeCursor` and read back with `decodeCursor(cursor, schema)` from `validation/cursor.ts` (an unknown cursor is `400 VALIDATION_FAILED`). The repository fetches `limit + 1` rows to know whether another page exists, and the sort ends on `id` so ties never repeat or skip a row.
- Request and response bodies are Zod schemas from `@gym/shared`; DTO types are inferred from them (`z.infer`). Register them for OpenAPI with `ApiZodBody`, `ApiZodQuery` and `ApiZodResponse`, then run `pnpm --filter api openapi` and commit `openapi.json` (CI checks it).
- **Every route declares who may call it**, from `src/auth/access.ts`: `@Public()`, `@SignedIn()`, `@Roles('owner', 'reception')`, `@AnyStaff()`, `@MemberOnly()` or `@DeviceToken(...kinds)` (a paired device by its `gym_device` cookie; no kinds means any kind). A route without one answers 500, so nothing is open by accident. The global `AuthGuard` reads the Better Auth session, or for `@DeviceToken` the device cookie, and calls `RequestContext.enter()` with the gym and the user (id, role) or the device id.
- Login is Better Auth's email OTP under `/api/auth/*` (ADR 0004, 0007): codes are hashed, 6 digits, 10 minutes, 3 tries; no sign-up through login. State-changing requests from another origin are refused before they reach a route.
- `RequestContext` (a singleton backed by `nestjs-cls`, see ADR 0003) holds `orgId`, `userId`, `role`. Inject it; never take `orgId` from params or body. Reading `orgId` when it is empty throws, and `enter()` works once per request. Public routes resolve the gym from its slug in the context guard (ADR 0002); the worker sets it with `cls.run()` per job.
- Changes run in `this.db.transaction()`: lock the row with `findForUpdate`, check the rules, write, then `this.audit.record(tx, …)` in the same transaction. Repeating an action that changes nothing (archive twice) returns the row without writing or auditing.
- Member status rules live only in `memberStatusOn()` (`@gym/shared`); the period it judges comes from `memberStatusFrom()` (`checkins.service.ts`), which reads the packs the same way a scan does. Anything that changes memberships (payments, storno, later freezes and the nightly job) recomputes the status with it inside the same transaction. Today and the grace days come from the database clock in the gym's time zone (`PaymentsRepository.clock`).
- Every `@Body`, `@Query` and `@Param` goes through `zodPipe(schema)` (`zodPipe(idSchema)` for ids). `test/route-rules.int.test.ts` fails if one doesn't, or if a route has no access rule.
- Errors: throw `AppError(code, httpStatus, message?, details?)`. Codes are SCREAMING_SNAKE and listed in `ERROR_CODES` in `@gym/shared` (add new ones there). `message` is short developer English; the web app translates the code into the user's language, the API never returns UI text. Responses are `{ code, message, details?, requestId }`. Postgres errors are mapped in `errors/database-errors.ts`; anything unknown becomes `INTERNAL_ERROR` without its message.
- Anything slow (email, PDFs, reports) is queued for the worker, never done in the request. Jobs that produce text for people (emails, push, PDFs) take the recipient's `locale` (any value of `Locale`) and render from that locale's template.
- Names in code, tables, columns and routes are English; user data (names, notes) is stored as typed.
- Time comes from the database clock: timestamps that the database compares or orders (`closed_at`, check-in times, anything checked against `now()`) are written as ``sql`now()` ``, never `new Date()` from the API server. Server clocks drift, and JavaScript dates only have millisecond precision while Postgres has microseconds.
- Rate limits are per client and route; public routes that check secrets (auth, registration, check-in codes) get their own strict named throttler.
- Unique constraints across gyms (`users_email_unique`, `organizations_slug_unique`) must be handled in the service so the answer is the same whether or not the value exists in another gym; never let the generic `CONFLICT` reveal it.
- The database connection comes from `API_DATABASE_URL` (a `gym_app` login that can't edit or delete payments), never from `DATABASE_URL` (the table owner, for migrations only). Fail at startup if it is missing.
- Emit Socket.IO events through `GymEventsService.emit(orgId, event, payload)` after the transaction commits.

## Running
- `pnpm --filter api dev` bundles with esbuild in watch mode and restarts Node; `build` writes `dist/main.js`; `start` runs it. Don't run the API with `tsx`: it loads `@nestjs/core` twice and dependency injection breaks (ADR 0006).

## Testing
- **One Nest app per integration test file.** `nestjs-cls` keeps process-wide state that closing an app tears down, so a second app in the same file breaks the first. Vitest runs each file in its own process; put other app configurations (offline database, low rate limit) in their own file, using `test/test-app.ts`.
- Unit tests mock the repository. Integration tests use the real database and must include an org-isolation test: data from org A is never visible to org B.
- Check-in rules (`CheckinService.evaluate`) need a table-driven test per status: active, expiring, grace days, unpaid, frozen, pending, repeated code within 2 minutes.
- Run: `pnpm --filter api test` and `pnpm --filter api test:int`.
