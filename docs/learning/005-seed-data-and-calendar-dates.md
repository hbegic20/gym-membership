# 005 · Seed data, the local reset and calendar date maths

**In one sentence:** `pnpm --filter db seed` fills a local database with one English demo gym (staff, plans, 50 members in every status, memberships, payments, shifts, a storno) using the same rules the API will follow, `pnpm --filter db reset` rebuilds the local database from scratch, and `@gym/shared` gained the date helpers both need.

```mermaid
flowchart LR
  RESET["pnpm --filter db reset"] --> GUARD{"DATABASE_URL on localhost?"}
  SEED["pnpm --filter db seed"] --> GUARD
  GUARD -->|no| STOP["refuse and exit"]
  GUARD -->|yes, reset| DROP["drop schemas public + drizzle"] --> MIGRATE["apply migrations 0000–0002"] --> RUN
  GUARD -->|yes, seed| RUN["runSeed()"]
  RUN --> LOGIN{"API_DATABASE_URL set?"}
  LOGIN -->|yes| ROLE["create / update login, grant gym_app"]
  LOGIN -->|no| SKIPLOGIN["print a hint"]
  ROLE --> GYM
  SKIPLOGIN --> GYM{"gym demo-gym exists?"}
  GYM -->|yes| SKIP["nothing to do"]
  GYM -->|no| TX["one transaction: gym, staff, plans, shifts, 50 members, memberships, history, payments, storno"]
```

## Terms

- **Seed:** sample data for development and demos. Ours is **deterministic**: a seeded random number generator (the same seed number always gives the same sequence) picks names and visit counts, so two runs on the same date produce the same members.
- **Idempotent:** running it twice has the same effect as running it once. The seed checks for the gym's slug and skips if it exists.
- **Calendar date maths:** adding days to `2026-12-24` without time zones. We convert to UTC midnight, add whole days, and convert back, so summer time can never turn one day into 23 hours.

## Walk-through

1. `packages/shared/src/calendar.ts`: `calendarToday(now)` (today in Sarajevo, `now` is a parameter so tests can fix the clock), `addDays`, `daysBetween`, `toCalendarDate`, `isCalendarDate`. The formatters now use the same parsing.
2. `packages/db/src/local-env.ts`: loads the local env file only if `DATABASE_URL` isn't set, and `requireLocalDatabaseUrl()` refuses any host other than `localhost`, `127.0.0.1` or `::1`. It checks the host with `pg-connection-string`, the parser `pg` itself uses, because a URL like `postgresql://…@localhost/db?host=prod.example.com` looks local to `new URL()` but makes `pg` connect to `prod.example.com` (found by the security review).
3. `packages/db/src/seed/demo-gym.ts`:
   - `memberScenarios()` lists the 50 members as data: 25 active, 8 expiring (4 ending within a week, 4 in grace days), 7 unpaid, 4 frozen, 6 pending (registered online, no membership yet).
   - `seedDemoGym(db, { today })` builds every row in memory, then inserts in one transaction. Member numbers come from `organizations.next_member_number`, exactly as the API will do it. History snapshots hold only plan, dates and visits, never names (ADR 0005, point 12).
   - Today's open shift has a payment, a duplicate of it and a storno of the duplicate ("Duplicate entry"); yesterday's shift is closed with 2 KM less counted than expected, so the reception screens have something realistic to show.
4. `packages/db/src/seed/api-login.ts`: creates the API's database login from `API_DATABASE_URL` and adds it to `gym_app`, in one transaction. It refuses protected roles (`gym_app`, `readonly`, `pg_*`, the owner), existing roles with admin rights, objects or other group memberships, and names Postgres would silently shorten (over 63 characters). It sends a SCRAM-SHA-256 verifier computed in Node instead of the password, so the password never appears in Postgres logs, and its errors show only the SQLSTATE code. Names are quoted with `escapeIdentifier` because `CREATE ROLE` can't take query parameters.
5. `run-seed.ts` and `reset.ts` are the two entry points behind the `seed` and `reset` scripts. `reset` validates both URLs before it drops anything and asks you to type the database name (or pass `--yes`), because an SSH or cloud proxy tunnel also looks like `localhost`.
6. The seed inserts rows directly, so the demo gym has no `audit_log` entries; audit rows come from the API's audit interceptor once it exists.

## Why this way

- **No faker library:** two short English name lists and a 10-line random generator give stable data with no dependency. Faker would add variety we don't need and changes its output between versions, which would make the seed tests unstable.
- **Reset drops the schema** because payments are append-only: `TRUNCATE` is blocked by our own triggers (note 004), which is exactly what we want in every environment except a developer's laptop.
- **Seeding writes historical timestamps from JavaScript** (payments "made" last month). That's fine for sample data; the rule "compared timestamps come from `now()`" (ADR 0005) is about live writes in the API.

## What could go wrong

| Risk | Covered by |
| --- | --- |
| Seed or reset runs against a real database | `isLocalDatabaseUrl` tests (incl. `?host=`, `?hostaddr=`, socket paths, `localhost.evil.example`), both commands call `requireLocalDatabaseUrl` first, and `reset` asks for the database name |
| Running the seed twice doubles the data | `does nothing when the gym already exists` |
| Statuses don't match the membership dates | `matches each status to its membership dates` |
| Member numbers skip or repeat | `numbers members 1 to 50 through the gym counter` |
| Personal data lands in append-only history | `keeps personal data out of membership history` |
| The API login can edit payments, takes over another role, or leaks its password | `ensureApiLogin` tests (signs in with the new password, SCRAM stored, protected and admin roles refused, error without the password) |
| A day is lost at New Year, in a leap year or at a summer-time switch, or `2026-02-30` passes as a date | `calendar.test.ts` (passes with the machine set to UTC, UTC+14 and UTC−8) |
| A timestamp without `Z` is read in the server's time zone | `timestamps without a time zone` tests |

## Exercise

Add a "trainer" staff login to the seed (`trainer@demo-gym.test`, role `trainer`, locale `en`), update the role list in `creates English, lowercase .test logins only`, and run `pnpm test:int`. Then run `pnpm --filter db reset` and find the new user with `psql` or the database MCP server.
