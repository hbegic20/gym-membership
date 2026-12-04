# 0003. RequestContext is built on nestjs-cls (AsyncLocalStorage)

- Status: accepted
- Date: 2026-12-04

## Context

Every repository needs the current `orgId` (and often `userId` and `role`). The check-in path must answer in under 300 ms, and the worker runs jobs with no HTTP request at all.

Options considered:

- A Nest `REQUEST`-scoped provider. Built in, but request scope spreads to every provider that depends on it, so services and repositories are created again for each request, and it can't be used in the worker.
- Passing `orgId` as an argument through every service and repository call. Explicit, but noisy, and a wrong value is easy to pass by mistake.
- `nestjs-cls`, which keeps a per-request store in Node's `AsyncLocalStorage`.

## Decision

- Use `nestjs-cls`. A guard fills the store after it resolves the gym (session, slug or device token, see ADR 0002).
- `RequestContext` is a singleton wrapper with typed getters `orgId`, `userId`, `role`. Reading `orgId` when the store is empty throws, so a query can never run without a gym ("fail closed").
- The worker wraps each job in `cls.run()` and sets the job's `orgId` before calling shared code.
- Unit tests mock `RequestContext`; integration tests run each request inside a store with a known gym.

## Consequences

- Services and repositories stay singletons, which keeps the hot path fast.
- The same repositories work in the API and the worker.
- The context feels implicit: nothing in a function's signature shows that it reads `orgId`. The learning note explains how `AsyncLocalStorage` follows async calls, and the org-isolation integration tests catch mistakes.
- `apps/api/CLAUDE.md` describes `RequestContext` as backed by `nestjs-cls`, not request-scoped.
