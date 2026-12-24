# 0005. The database itself guards org isolation and money rules

- Status: accepted
- Date: 2026-12-24

## Context

Rules 1–3 (every query scoped by `org_id`, money in feninga, payments never deleted) are enforced in the API, but one missed `where` or a bug in a new endpoint would be enough to leak another gym's data or change a payment. The first schema (`packages/db`, migrations `0000`–`0002`) is the cheapest moment to add a second line of defence. We also had to choose ID and date types that every later table will copy.

## Decision

1. **Composite foreign keys carry `org_id`.** Each table has `unique (org_id, id)`, and every reference uses both columns, e.g. `payments (org_id, member_id) → members (org_id, id)`. Postgres rejects a row that points at another gym's member, plan, staff member, shift or payment. A payment's membership must also belong to the payment's member: `(org_id, member_id, membership_id) → memberships (org_id, member_id, id)`.
2. **Payments, audit log and membership history are append-only.** Triggers reject `UPDATE`, `DELETE` and `TRUNCATE` with SQLSTATE `GY001`. A storno is a new payment with a negative amount, `storno_of` and a reason of at least 3 characters.
3. **Storno is checked by the database.** `storno_of` is unique (no double storno, even with two receptionists at once) and can't point at its own row. A `BEFORE INSERT` trigger (SQLSTATE `GY002`) requires the original to already exist in the same gym, so a storno can't be inserted before its original, in the same statement or in an uncommitted transaction. It must reverse the original's amount, member, method and membership, and a storno can't itself be stornoed. The trigger functions pin `search_path`.
4. **Idempotency keys** are required on payments and unique per gym, so a double click or a retried request cannot record a payment twice.
5. **One open shift per staff member**, enforced by a partial unique index on `(org_id, staff_id) where closed_at is null`. Expected cash may be negative (a shift whose only movement is a storno); counted cash may not.
6. **Membership periods are `date` columns** (`starts_on`, `ends_on`, `frozen_until`), returned as `YYYY-MM-DD` strings. "Paid until" is a day on the calendar, so it can never move because of a time zone. Moments in time (payments, shifts, audit, sessions) are `timestamptz` in UTC.
7. **IDs are UUIDv7** generated in TypeScript (`newId()`): not guessable as counters, sortable by creation time so B-tree indexes stay compact. Postgres 17 has no built-in v7. Better Auth must be configured to use `newId()` when the auth module is built.
8. **Member numbers** (`MBR-0412`) come from `organizations.next_member_number`, incremented in the same transaction as the insert, and are unique per gym.
9. **Member status is stored** (`members.status`) and kept current by the payment flow and the nightly job, so lists and check-in read one indexed column.
10. **Better Auth's tables** (`sessions`, `accounts`, `verifications`) have no `org_id`; they hang off `users`, which does. Only Better Auth queries them. `(provider_id, account_id)` is unique, so one identity can't be linked to two users. When the auth module is built, Better Auth must be configured to keep secrets out of plain text: email OTPs stored hashed (`storeOTP: 'hashed'`), OAuth tokens encrypted (`encryptOAuthTokens: true`), short session expiry, and a decision on hashing session tokens or keeping sessions in Redis.
11. **The API runs as `gym_app`, not as the table owner.** Migration `0002` creates the `NOLOGIN` role `gym_app` with `SELECT, INSERT, UPDATE, DELETE` on all tables (and on future tables by default), then revokes `UPDATE, DELETE, TRUNCATE` on `payments`, `audit_log` and `membership_history`. Each environment creates its own login user `IN ROLE gym_app`; no password is in a migration. As a non-owner, the API can't disable or drop the triggers either. A migration that adds another append-only table must revoke the same rights on it.
12. **No personal data in append-only JSON.** `audit_log.before/after` and `membership_history.snapshot` store IDs and non-personal fields only (dates, amounts, status, plan), never names, phone numbers or emails, so anonymising a member later never requires changing an append-only row. The audit interceptor follows this rule.

Not now: Postgres row-level security. It would be a third layer, but it needs a per-request `set_config` on every connection and complicates pooling; points 1–3 and the org-isolation tests cover the risk for the pilot. Revisit for the multi-gym SaaS (phase 2).

## Consequences

- A whole class of bugs (cross-gym references, edited or deleted payments, double storno, double payment) fails loudly in Postgres instead of corrupting data. The API maps `23503`, `23505`, `GY001` and `GY002` to error codes like `PAYMENT_ALREADY_STORNOED`.
- Tests can't clean up by truncating; each integration test creates its own gym instead (`packages/db/test/factories`).
- Deleting a member who has payments is impossible; "delete my data" (GDPR-style) anonymises the member row instead. That flow gets its own decision when it is built.
- The migration owner can still switch the triggers off; only migrations and deploys use it. The API connects with `API_DATABASE_URL`, a login user in `gym_app`, and never falls back to the owner's `DATABASE_URL`, which only migrations, seeds and deploys use. Locally `pnpm --filter db seed` creates that login; staging and production create theirs in the deploy phase (weeks 7–8).
- Because emails are unique across the app (ADR 0002), `/register` must answer the same way whether or not the email exists, so it doesn't reveal that someone is a member of another gym.
- Timestamps are set by the database clock (`now()`): `created_at` by default, `updated_at` on every update, and the API writes `closed_at` and similar fields as `now()`. Mixing the API server's clock (millisecond precision, can drift) with the database's (microseconds) made `closed_at >= opened_at` fail when a shift closed within the same millisecond.
- `docs/plan.md` uses `starts_on` / `ends_on` instead of `starts_at` / `ends_at`.
