# apps/api (NestJS)

## Module layout
Each feature is a module in `src/modules/<name>/`:
```
<name>.module.ts
<name>.controller.ts     HTTP only: validate with ZodValidationPipe, @Roles guard, call the service
<name>.service.ts        business rules; multi-step changes in db.transaction()
<name>.repository.ts     Drizzle queries only, always .where(eq(table.orgId, ctx.orgId))
<name>.controller.spec.ts / <name>.service.spec.ts
<name>.int.spec.ts       integration test against real Postgres (Testcontainers)
```
Planned modules: auth, orgs, staff, members, plans, memberships, payments, credentials, checkins, devices, notifications, reports, audit. Look in `src/modules/` for the ones that exist so far. Create new ones with the `new-api-module` skill.

## Conventions
- Routes: `/api/v1/<plural-noun>`, actions as sub-resources (`POST /payments/:id/storno`). Cursor pagination `?cursor=&limit=50`.
- Request and response bodies are Zod schemas from `@gym/shared`; DTO types are inferred from them (`z.infer`). Register them for OpenAPI with `@ApiBody`/`@ApiResponse` via the zod-openapi helper.
- Roles: `@Roles('owner' | 'reception' | 'trainer')` on staff routes; member routes live under `/me` and use `@MemberOnly()`; devices use `@DeviceToken()`.
- `RequestContext` (a singleton backed by `nestjs-cls`, see ADR 0003) holds `orgId`, `userId`, `role`. Inject it; never take `orgId` from params or body. Reading `orgId` when it is empty throws. Public routes resolve the gym from its slug in the context guard (ADR 0002); the worker sets it with `cls.run()` per job.
- Errors: throw `AppError(code, httpStatus, details?)`. Codes are SCREAMING_SNAKE (`MEMBERSHIP_EXPIRED`, `PAYMENT_ALREADY_STORNOED`). The web app translates codes into Bosnian or English; the API never returns UI text.
- Anything slow (email, PDFs, reports) is queued for the worker, never done in the request. Jobs that produce text for people (emails, push, PDFs) take the recipient's `locale` (any value of `Locale`) and render from that locale's template.
- Names in code, tables, columns and routes are English; user data (names, notes) is stored as typed.
- Time comes from the database clock: timestamps that the database compares or orders (`closed_at`, check-in times, anything checked against `now()`) are written as ``sql`now()` ``, never `new Date()` from the API server. Server clocks drift, and JavaScript dates only have millisecond precision while Postgres has microseconds.
- The database connection comes from `API_DATABASE_URL` (a `gym_app` login that can't edit or delete payments), never from `DATABASE_URL` (the table owner, for migrations only). Fail at startup if it is missing.
- Emit Socket.IO events through `GymEventsService.emit(orgId, event, payload)` after the transaction commits.

## Testing
- Unit tests mock the repository. Integration tests use the real database and must include an org-isolation test: data from org A is never visible to org B.
- Check-in rules (`CheckinService.evaluate`) need a table-driven test per status: active, expiring, grace days, unpaid, frozen, pending, repeated code within 2 minutes.
- Run: `pnpm --filter api test` and `pnpm --filter api test:int`.
