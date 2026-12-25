# 009 · The plans module: the first API module that changes data, with its audit trail

**In one sentence:** the owner creates, renames, reprices, archives and restores the gym's plans ("Monthly 50 KM", "10 visits"), reception can read them, and every change is saved together with an audit entry in one transaction, so no change can exist without a record of who made it.

```mermaid
sequenceDiagram
  participant B as Browser
  participant G as AuthGuard
  participant C as PlansController
  participant S as PlansService
  participant R as PlansRepository
  participant A as AuditLog
  participant DB as Postgres
  B->>G: PATCH /api/v1/plans/:id {priceFeninga: 5500}
  G->>G: @Roles('owner')? enter RequestContext (gym, user, role)
  G->>C: update(id, changes)
  C->>C: zodPipe(idSchema), zodPipe(updatePlanSchema)
  C->>S: update(id, changes)
  S->>DB: BEGIN
  S->>R: findForUpdate(tx, id)
  R->>DB: select … where org_id = $gym and id = $id for update
  S->>S: archived? → 409 PLAN_ARCHIVED · nothing changed? → return
  S->>R: update(tx, id, {priceFeninga})
  R->>DB: update … where org_id = $gym and id = $id returning …
  S->>A: record(tx, {action: update, before, after})
  A->>DB: insert into audit_log (org_id, actor_id from context, …)
  S->>DB: COMMIT
  C-->>B: 200 plan
```

```mermaid
stateDiagram-v2
  [*] --> Active: POST /plans
  Active --> Active: PATCH (name, price)
  Active --> Archived: POST /:id/archive
  Archived --> Active: POST /:id/restore (409 if the name is taken again)
  Archived --> Archived: archive again (no change, no audit)
```

## Terms

- **Transaction:** a group of writes the database saves all together or not at all (`BEGIN … COMMIT`). If anything inside fails, everything is rolled back.
- **Row lock (`select … for update`):** the row stays reserved for this transaction until it commits; a second request changing the same plan waits instead of working from stale data.
- **Partial unique index:** a uniqueness rule that applies only to some rows. Ours, `plans_org_id_active_name_unique`, is on `(org_id, lower(name))` only where `archived_at is null`: two active plans in a gym can't share a name in any letter case, but an archived plan's name can be reused.
- **Idempotent:** doing it twice has the same effect as once. Archiving an archived plan returns it unchanged and writes nothing.
- **Pipe:** Nest code that checks and transforms one argument before the handler runs. `zodPipe(schema)` refuses invalid input with `400 VALIDATION_FAILED`.

## Walk-through

1. `packages/db/src/schema/plans.ts` + migration `0004_unique_active_plan_names.sql`: the partial unique index.
2. `packages/shared/src/schemas/plan.ts`: `createPlanSchema` (type and length fixed at creation), `updatePlanSchema` (only name and price, at least one), `planListQuerySchema` (`includeArchived`, default false), `planSchema` and `planListSchema` for responses. New codes in `errors.ts`: `PLAN_NOT_FOUND`, `PLAN_NAME_TAKEN`, `PLAN_ARCHIVED`.
3. `apps/api/src/modules/plans/plans.controller.ts`: routes, roles, pipes and OpenAPI. Archive and restore are sub-resources (`POST /plans/:id/archive`) answering 200 with the plan.
4. `plans.service.ts`: rules. `create` inserts and audits; `update` locks, refuses archived plans, writes only fields that differ; `setArchived` locks and does nothing if already in that state.
5. `plans.repository.ts`: every query includes `org_id = context.orgId`, also the locking `select` and the `update`. Rows become the shared `Plan` type (`archivedAt` as an ISO string).
6. `apps/api/src/audit/audit-log.ts`: `AuditLog.record(tx, entry)` inserts into `audit_log` with the gym and actor from `RequestContext`.
7. `apps/api/src/errors/database-errors.ts`: Postgres error `23505` on the new index → `409 PLAN_NAME_TAKEN` with `details.field = 'name'`.

## Why this way

- **Audit in the transaction, not in an interceptor** (ADR 0008). An interceptor runs after the controller, outside the transaction: if its write failed, the change would stay without an audit entry, and it couldn't see the locked "before" state. The cost: each service must call `record`, and the integration tests check it.
- **The database enforces unique names**, not a "does it exist?" query first. Two owners clicking at the same moment would both pass a check; the index lets exactly one through (tested with two parallel requests).
- **Type and length can't change**, only name and price. Memberships were sold on them; changing "30 days" to "60 days" would rewrite history. Make a new plan instead. A new price only applies to new sales: payments keep the amount that was paid, and memberships keep their own start and end dates.
- **Another gym's plan answers `404 PLAN_NOT_FOUND`**, the same as a plan that doesn't exist, so ids from other gyms reveal nothing. The name conflict is per gym, so `409` reveals nothing either.
- **No pagination on the list**: a gym has a handful of plans. If that ever changes, the response is already `{ items }`, so a `cursor` can be added without breaking clients.

## What could go wrong

| Risk | Test |
|---|---|
| Plan of gym A visible or changeable by gym B | `plans.int.test.ts` › org isolation (every route, and nothing audited) |
| Reception or a member changes plans | › who may do what |
| Two creates with the same name both succeed | › creates only one plan when the same name is sent twice at once |
| A change without an audit row, or one with the wrong actor | › creating a plan, › changing a plan, › archiving and restoring |
| Archived plan edited, or restored over a newer one with its name | › refuses to change an archived plan, › refuses to restore … |
| A future route without a role or a Zod pipe | `route-rules.int.test.ts` |
| Rules wrong when the database isn't involved | `plans.service.test.ts` |

## Exercise

Add an optional `description` (max 200 characters) to plans end to end: a column in a new migration, the field in `createPlanSchema`, `updatePlanSchema` and `planSchema`, the repository's `planColumns`, and one integration test that creates a plan with a description and checks the audit row's `after` has it. Then run `pnpm --filter api openapi` and see what changed in `openapi.json`.
