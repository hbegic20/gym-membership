---
name: new-api-module
description: Scaffold a new NestJS feature module in apps/api (controller, service, repository, Zod schemas, tests) following Članarina's layers and multi-gym rules. Use when adding a new API resource such as plans, freezes or classes.
argument-hint: [module-name-plural] [short description]
---

Create a new API module for: $ARGUMENTS

You build the whole module as a senior engineer; the developer reviews the pull request.

Follow these steps in order and stop for approval after step 2.

1. **Read first:** `CLAUDE.md`, `apps/api/CLAUDE.md`, an existing module of similar shape in `src/modules/` (prefer `plans/`), and `packages/db/src/schema/`. If no module exists yet, follow [templates.md](templates.md) alone.
2. **Plan (then wait for approval):** list
   - the table(s) and columns to add in `packages/db/src/schema/<name>.ts` (always `id`, `orgId` with an index, `createdAt`, `updatedAt`; money as integer feninga; soft delete with `archivedAt` if rows are referenced elsewhere)
   - the Zod schemas to add in `packages/shared/src/<name>.ts` (create, update, response, list query)
   - the routes, each with its role guard and request/response schema
   - the service rules and which of them need a transaction
   - the events to emit, jobs to queue, and audit actions
   - the tests you will write
3. **Schema:** add the Drizzle table, export it from the schema index, run `pnpm --filter db generate` and check the generated SQL. Never edit an existing migration.
4. **Shared schemas:** add Zod schemas and inferred types, export from `packages/shared/src/index.ts`.
5. **Module files:** create them from [templates.md](templates.md), replacing `Plan`/`plan`/`plans` with the new names. Register the module in `src/app.module.ts`.
6. **Tests first for the rules:** service unit tests (table-driven), then the integration test including the org-isolation case. Watch them fail for the right reason, then write the service and repository until they pass.
7. **API client:** `pnpm --filter api openapi && pnpm --filter web gen:api`.
8. **Verify:** `pnpm --filter api lint && pnpm --filter api typecheck && pnpm --filter api test && pnpm --filter api test:int`.
9. **Review:** run the `security-reviewer` agent on the change and fix what it finds.
10. Summarise: files created, routes added, tests written, anything left open, the learning note, and the branch pushed with its commits (CLAUDE.md, Git).
