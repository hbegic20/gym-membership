# Module templates

The plans module is the template. Copy its files and rename `Plan` / `plan` / `plans`; don't copy code from this page, it only says what each file must keep. Reading the real files avoids a template that drifts from the code.

| File | Copy from | Must keep |
|---|---|---|
| Table | `packages/db/src/schema/plans.ts` | `id()`, `orgId` with an index, `unique(<table>_org_id_id_unique)` so other tables can use a same-gym composite foreign key, `...timestamps`, money as `integer` feninga with a `check` that names the rule, `archivedAt: instant()` for rows referenced elsewhere |
| Zod schemas | `packages/shared/src/schemas/plan.ts` | `z.strictObject` for every input (unknown fields are refused), limits from `LIMITS`, an update schema that lists only the fields that may change and refuses `{}`, a response schema, a list query schema with defaults |
| Error codes | `packages/shared/src/errors.ts` | `<ENTITY>_NOT_FOUND` and one code per rule; map named constraints in `apps/api/src/errors/database-errors.ts` (`CONSTRAINT_ERRORS`, and `PUBLIC_CONSTRAINT_FIELDS` for the field name) |
| Repository | `apps/api/src/modules/plans/plans.repository.ts` | every query filtered by `this.context.orgId`, including `update … where` and `select … for update`; writes take the `Transaction`; rows are mapped to the shared response type (dates to ISO strings); `sql\`now()\`` for timestamps the database compares |
| Service | `apps/api/src/modules/plans/plans.service.ts` | every change in `this.db.transaction()`, rows locked with `findForUpdate` before a rule is checked, `this.audit.record(tx, …)` inside the same transaction, repeated actions (archive twice) return the row without writing or auditing |
| Controller | `apps/api/src/modules/plans/plans.controller.ts` | an access rule on every route, `zodPipe(schema)` on every `@Body`, `@Query` and `@Param` (`zodPipe(idSchema)` for ids), `ApiZodBody` / `ApiZodQuery` / `ApiZodResponse`, `@HttpCode(200)` for action routes that return the row |
| Module | `apps/api/src/modules/plans/plans.module.ts` | controller plus service and repository; register it in `src/app.module.ts` |
| Unit test | `apps/api/src/modules/plans/plans.service.test.ts` | fake repository, audit and `db.transaction`; one test per rule; table-driven where cases repeat |
| Integration test | `apps/api/test/plans.int.test.ts` | each role, validation, unique names including two requests at once, an audit row with the actor, and the org-isolation block (another gym gets `NOT_FOUND` on every route and changes nothing) |

Checks that run on every module without extra work: `test/route-rules.int.test.ts` fails if a route has no access rule or an input without a Zod pipe, and CI fails if `openapi.json` or the migrations are out of date.

Every constructor parameter needs `@Inject(Token)` (ADR 0006). `AuditLog` and `RequestContext` are global; `DATABASE` comes from `src/database/database.module.ts`. Add new audit entities and actions to the types in `src/audit/audit-log.ts`.
