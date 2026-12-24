# 0006. API runtime: NestJS 12 on Express, bundled with esbuild, explicit injection

- Status: accepted
- Date: 2026-12-24

## Context

`apps/api` imports `@gym/shared` and `@gym/db` as TypeScript source with extension-less imports (ESM, bundler resolution). NestJS normally relies on `emitDecoratorMetadata` to see constructor parameter types, which esbuild (and so `tsx` and Vitest) cannot emit; SWC can, but Node can't run SWC's per-file output of these packages without rewriting every import to `.js` or adding a runtime loader. We also needed a Zod bridge: `nestjs-zod` 5.6 only supports Nest up to 11.

## Decision

1. **NestJS 12 on Express 5.** Better Auth and Socket.IO plug into Express directly; at our traffic Fastify's speed doesn't matter.
2. **No decorator metadata. Every constructor parameter has an explicit `@Inject(Token)`.** Nest's own packages ship their metadata compiled in, so only our code needs this.
3. **esbuild bundles our code** (`apps/api/build.mjs`): `src/main.ts` and `src/openapi.ts` become `dist/*.js`, with `@gym/*` packages inlined and every other dependency left external. Development uses the same bundle in watch mode and restarts Node. We don't run the API with `tsx`: it loads `@nestjs/core` twice (once through its ESM loader, once through `require`), so `Reflector` exists as two classes and dependency injection fails.
4. **Our own `ZodValidationPipe`** (`zodPipe(schema)`) with the shared schemas, and OpenAPI from Zod 4's built-in `z.toJSONSchema(..., { target: 'openapi-3.0' })` through `ApiZodBody` / `ApiZodQuery` / `ApiZodResponse`. `openapi.json` is committed and CI checks it matches the code.
5. **One error shape** `{ code, message, details?, requestId }` with codes from `ERROR_CODES` in `@gym/shared`. Postgres errors map to codes (`PAYMENT_ALREADY_STORNOED`, `IDEMPOTENCY_KEY_REUSED`, `INVALID_STORNO`, `REFERENCE_NOT_FOUND`, …); everything else is `INTERNAL_ERROR` without its message.
6. **Baseline:**
   - Config is validated with Zod at startup. `NODE_ENV` is required, `APP_URL` must be https in production, and the owner login is refused twice: by comparing the parsed `DATABASE_URL`, and at startup by asking Postgres whether the login can update, delete or truncate payments, owns them or is a superuser.
   - helmet, CORS for the `APP_URL` origin only, a 100 KB JSON body limit.
   - A rate limit per client and route (in memory for now). Only the liveness check skips it; the readiness check is limited and caches its database result for 3 s. `TRUST_PROXY` must equal the exact number of proxies.
   - Request ids: an incoming `x-request-id` is kept only behind a trusted proxy.
   - pino logs: redaction of personal fields and secrets at three levels, no query strings, and for errors a cleaned copy (name, SQLSTATE, constraint, stack frames) that never includes a query's parameters or a failing row.
   - Error `details` name a field only for an allowlist of constraints. Unique constraints that span gyms (`users_email_unique`, `organizations_slug_unique`) return a bare `CONFLICT`; services that touch them must answer the same way whether or not the value exists elsewhere.
   - Swagger is served only in development.

## Consequences

- Constructors are a little more verbose. A forgotten `@Inject` fails at startup with "Nest can't resolve dependencies", and the integration tests boot the real app, so it can't reach production.
- Dev, CI and production all run the same esbuild output.
- The in-memory rate limit is per process; with more than one API instance it moves to Redis (deploy phase). Auth routes get their own, much stricter named limit in the auth PR (a 6-digit code must not be guessable at 300 tries a minute).
- `nestjs-cls` keeps process-wide state, so integration tests use one Nest app per test file.
- When `nestjs-zod` supports Nest 12 we could switch, but the pipe is 30 lines and has no reason to change.
