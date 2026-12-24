---
name: new-api-module
description: Scaffold a new NestJS feature module in apps/api (controller, service, repository, Zod schemas, tests) following Članarina's layers and multi-gym rules. Use when adding a new API resource such as plans, freezes or classes.
argument-hint: [module-name-plural] [short description]
---

Create a new API module for: $ARGUMENTS

The developer is learning backend and writes the core logic themselves. You scaffold, write the failing tests, review and teach. Write the service rules or repository queries yourself only when the developer asks for it.

Follow these steps in order and stop for approval after step 2.

1. **Read first:** `CLAUDE.md`, `apps/api/CLAUDE.md`, an existing module of similar shape in `src/modules/` (prefer `plans/`), and `packages/db/src/schema/`. If no module exists yet, follow [templates.md](templates.md) alone.
2. **Plan (then wait for approval):** list
   - the table(s) and columns to add in `packages/db/src/schema/<name>.ts` (always `id`, `orgId` with an index, `createdAt`, `updatedAt`; money as integer feninga; soft delete with `archivedAt` if rows are referenced elsewhere)
   - the Zod schemas to add in `packages/shared/src/<name>.ts` (create, update, response, list query)
   - the routes, each with its role guard and request/response schema
   - the service rules and which of them need a transaction
   - the events to emit, jobs to queue, and audit actions
   - the tests you will write
   - who writes what: what you scaffold, and which service rules and repository queries the developer writes
3. **Schema:** add the Drizzle table, export it from the schema index, run `pnpm --filter db generate` and check the generated SQL. Never edit an existing migration.
4. **Shared schemas:** add Zod schemas and inferred types, export from `packages/shared/src/index.ts`.
5. **Module files:** create them from [templates.md](templates.md), replacing `Plan`/`plan`/`plans` with the new names. Register the module in `src/app.module.ts`. Give the service and repository the agreed method signatures, and leave their bodies to the developer.
6. **Tests first for the rules:** service unit tests (table-driven), then the integration test including the org-isolation case. Run them and check that they fail for the right reason (missing logic, not a broken setup).
7. **Hand over:** give the developer the list of failing tests and the methods to write. Review what they write and give hints in levels (nudge, then pointer, then snippet) instead of the full solution, until the tests pass.
8. **API client:** `pnpm --filter api openapi && pnpm --filter web gen:api`.
9. **Verify:** `pnpm --filter api lint && pnpm --filter api typecheck && pnpm --filter api test && pnpm --filter api test:int`.
10. **Review:** run the `security-reviewer` agent on the change. Explain each finding and let the developer fix the logic.
11. Summarise: files created, routes added, tests written, anything left open, the learning note built from the developer's code, and the branch pushed with its commits (CLAUDE.md, Git).
