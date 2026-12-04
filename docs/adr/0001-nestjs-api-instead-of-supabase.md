# 0001. Own NestJS API instead of Supabase as the backend

- Status: accepted
- Date: 2026-12-03

## Context

The app stores members' personal data and cash payments for several gyms. Supabase could cover the whole backend (Postgres, Auth, Row Level Security, Edge Functions, Realtime, Storage, pg_cron) and would reach an MVP faster. The developer already built one Supabase app and wants to learn building and running a backend.

## Decision

Business logic lives in a NestJS API that is the only thing allowed to touch the database. Postgres is managed (Neon, or Supabase used only as a database later). The browser never talks to the database directly.

## Consequences

- Gym data isolation is enforced in one place (`org_id` in every repository) and covered by integration tests, instead of depending on every RLS policy being right.
- Money rules (activation, storno, shift close) are TypeScript services with unit and integration tests.
- More to build and run: auth library, API host, worker host, CI/CD. Mitigated with Better Auth and managed hosting.
- No lock-in: every part runs in Docker and can move between hosts.
