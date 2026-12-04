# 0004. Better Auth uses our `users` table

- Status: accepted
- Date: 2026-12-04

## Context

Better Auth (email one-time codes) needs its own tables for users, sessions, linked accounts and verification codes. Our plan already has a `users` table with `org_id`, `role` and `locale`.

Options considered: let Better Auth use our `users` table with extra fields; keep Better Auth's user table and our `users` table side by side, linked 1:1; or use Better Auth's `organization` plugin for gyms and roles.

## Decision

- Better Auth's user model is mapped to our `users` table, with `orgId`, `role` and `locale` as additional fields. Its `sessions`, `accounts` and `verifications` tables are added next to it.
- All of these tables are Drizzle schema in `@gym/db` and go through the normal migration flow (`pnpm --filter db generate`), like any other table.
- Login uses Better Auth's own routes under `/api/auth/*` with the email OTP plugin (6-digit code, 10 minutes, rate-limited). We don't wrap them in our own `/auth/email-code` and `/auth/verify` endpoints.
- We don't use the `organization` plugin; gyms stay in our `organizations` table.

## Consequences

- One row per person and one source of truth for email, role and language.
- Upgrading Better Auth may change its tables; we review the generated migration on each upgrade.
- The web app calls Better Auth's client for login instead of the generated API client.
- `docs/architecture.md` lists the Better Auth routes instead of `/auth/email-code` and `/auth/verify`.
