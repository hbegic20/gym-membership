# 007 · The API foundation: what happens to one request

**In one sentence:** `apps/api` is now a running NestJS app with validated config, a database connection as the restricted `gym_app` login, a per-request context for the gym, one error format, security headers, rate limiting, redacted logs, health checks and OpenAPI docs; feature modules (auth, plans, members, payments) plug into it next.

```mermaid
sequenceDiagram
  participant B as Browser
  participant M as Express middleware
  participant G as Guards
  participant P as Pipe
  participant C as Controller
  participant S as Service / Repository
  participant F as ErrorFilter
  B->>M: POST /api/v1/plans
  M->>M: request id · helmet · CORS · JSON body (≤100 KB) · CLS store · pino log
  M->>G: ThrottlerGuard (rate limit), later the auth guard sets RequestContext
  G->>P: zodPipe(createPlanSchema): trim, check, reject unknown fields
  P->>C: CreatePlanInput (typed)
  C->>S: create(plan) using RequestContext.orgId
  S-->>C: row
  C-->>B: 201 JSON
  Note over P,F: any throw (AppError, Zod, Postgres, Nest, body parser) goes to ErrorFilter
  F-->>B: { code, message, details?, requestId }
```

## Terms

- **Middleware:** functions that run on every request before routing (headers, body parsing, logging).
- **Guard:** decides whether a request may reach the route (rate limit now, login and roles later).
- **Pipe:** transforms and validates a parameter; ours runs a Zod schema.
- **Dependency injection (DI):** Nest builds each class and passes in what its constructor asks for. We always say which token with `@Inject(...)` (ADR 0006).
- **CLS (continuation-local storage):** a per-request store that follows `await` calls, so `RequestContext.orgId` is the right gym anywhere in the call chain (ADR 0003).
- **CORS:** browser rules for which websites may call the API; only `APP_URL` may, with cookies.

## Walk-through, in request order

1. `src/main.ts` loads the local env file outside production, `loadConfig()` validates it (`config/config.ts`), `createApp()` (`app.ts`) builds the app, `assertRestrictedLogin()` asks Postgres whether the login could change payments and refuses to start if so, and it listens on `PORT`.
2. `app.ts` adds `requestIdMiddleware` (accepts a sane incoming `x-request-id`, else a new UUIDv7, echoed in the response), `helmet()`, CORS, the JSON body parser with a 100 KB limit, the `/api/v1` prefix, shutdown hooks and, outside production, Swagger at `/api/docs`.
3. `app.module.ts` registers pino (`logging/logger.ts`: redacts cookies, authorization, emails, codes, passwords; logs only method and path, never the query string), `nestjs-cls`, the throttler, `DatabaseModule` (one pool for `API_DATABASE_URL`, closed on shutdown), `RequestContext`, the global `ErrorFilter` and `ThrottlerGuard`.
4. `validation/zod.ts`: `zodPipe(schema)` returns the parsed value or throws `AppError('VALIDATION_FAILED', 400, …, { issues })` with path and code per problem, never the rejected input.
5. `context/request-context.ts`: `orgId` throws if no guard set it (fail closed), `enter()` refuses to switch a request to another gym.
6. `errors/`: `AppError`; `database-errors.ts` maps Postgres SQLSTATEs and constraint names to our codes; `error.filter.ts` turns anything into the response shape and logs 5xx with the request id.
7. `health/health.controller.ts`: `GET /api/v1/health` (alive, never rate limited) and `/health/ready` (database answers within 2 s, else 503; rate limited and cached for 3 s so a flood can't drain the connection pool check-in needs).

The security review of this PR found that error logs could have contained a failed query's parameters (emails, rows), that constraint names in errors could reveal whether an email exists in another gym, and that the readiness check could be flooded. `logging/loggable-error.ts`, the constraint allowlist in `database-errors.ts` and the health cache fix those, each with tests.

## Why this way

- **Explicit `@Inject` instead of decorator metadata** lets one esbuild bundle run everywhere; the alternative (SWC plus rewriting every import in every package to `.js`) touches the whole repo for no product gain. See ADR 0006 for the `tsx` double-load bug that ruled out the simplest option.
- **Fail closed everywhere:** a missing gym in the context, a missing env var, an unknown error, an unexpected field, all stop the request instead of guessing.
- **Errors carry codes, not sentences,** so every language can translate them (CLAUDE.md, Languages).

## What could go wrong

| Risk | Covered by |
| --- | --- |
| The API starts with the owner login or a missing URL | `config.test.ts` (also catches the same login written differently) and `restricted-login.int.test.ts` (asks the database) |
| A failed query's values (emails, a failing row) end up in the logs | `loggable-error.test.ts` |
| An error reveals that an email exists in another gym | `reveals nothing about the cross-gym constraint …` |
| A forged `X-Forwarded-For` dodges the rate limit | `rate-limit.int.test.ts`, `rate-limit-proxy.int.test.ts` |
| The API docs are public in production | `production.int.test.ts` |
| A route queries before the gym is known | `request-context.test.ts`, `fails closed when a route reads the gym…` |
| Two requests see each other's gym | `keeps two concurrent requests apart` |
| A client sets `orgId` in a body | `rejects a body that tries to choose the gym` |
| An error leaks SQL, a password or a permission detail | `database-errors.test.ts`, `error.filter.test.ts`, `runs as gym_app… leaks nothing` |
| Logs contain cookies, emails or codes | `logger.test.ts` |
| Another website calls the API with the user's cookies | `does not allow other origins` |
| Someone floods the API, or health checks get blocked | `rate-limit.int.test.ts` |
| A huge body or broken JSON crashes a route | `refuses a body over 100kb`, `answers 400 to malformed JSON` |
| `openapi.json` drifts from the code | CI step "OpenAPI spec matches the API" |

## Exercise

Add `GET /api/v1/health/version` that returns `{ version: string }` from `process.env.APP_VERSION` (default `"dev"`): add the field to `loadConfig` and `config.test.ts`, return it from `HealthController`, add one integration test, then run `pnpm --filter api openapi` and look at the diff in `openapi.json`.
