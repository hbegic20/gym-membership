# 006 · Shared validation schemas (Zod)

**In one sentence:** `@gym/shared` now holds the Zod schemas that describe what the API accepts and returns for members, plans and payments, so the NestJS controllers and the React forms validate the same way and share the inferred TypeScript types.

```mermaid
flowchart LR
  FORM["Web form<br/>React Hook Form + zodResolver(createPlanSchema)"] -->|JSON| CTRL["API controller<br/>ZodValidationPipe(createPlanSchema)"]
  CTRL -->|"CreatePlanInput (typed, trimmed, checked)"| SVC["Service rules"]
  SVC --> REPO["Repository + org_id"] --> DB[("Postgres checks")]
  SHARED["@gym/shared/schemas"] -.-> FORM
  SHARED -.-> CTRL
  DOMAIN["@gym/shared/domain<br/>MEMBER_STATUSES, PLAN_TYPES…"] -.-> SHARED
  DOMAIN -.-> ENUMS["@gym/db pgEnum"]
```

## Terms

- **Schema (Zod):** a description of valid data that can check a value (`safeParse`) and produce its TypeScript type (`z.infer`). One definition, two uses.
- **DTO (data transfer object):** the shape of data sent over the API. Our DTO types are inferred from the schemas (`CreatePlanInput`, `Payment`), never written by hand.
- **Strict object:** a schema that rejects unknown fields. Our input schemas are strict, so a body with `orgId`, `status` or `takenBy` fails instead of being quietly ignored (this blocks **mass assignment**, where a client sets fields it shouldn't).
- **Normalisation:** cleaning input while validating: names are trimmed, emails trimmed and lowercased.

## Walk-through

1. `src/domain.ts`: the fixed value lists (`USER_ROLES`, `STAFF_ROLES`, `MEMBER_STATUSES`, `PLAN_TYPES`, `PAYMENT_METHODS`) and `LIMITS`. `@gym/db` builds its Postgres enums from these lists, so the database and the API can never disagree on a status name.
2. `src/schemas/primitives.ts`: building blocks. `feningaSchema` is `z.int()`, which rejects `50.5`, `NaN` and integers above 2^53; `priceFeningaSchema` and `positiveFeningaSchema` add bounds. `calendarDateSchema` uses `isCalendarDate` (so `2026-02-30` fails), `instantSchema` requires `Z` or an offset, `pageQuerySchema` turns `?limit=20` from a query string into a number and defaults it to 50.
3. `member.ts`, `plan.ts`, `payment.ts`: for each resource a create/record input, an update input (at least one field, only the fields that may change), a list query and a response schema. `recordPaymentSchema` has no `takenBy` or `orgId`: the API takes those from the session and request context (rule 1). `stornoPaymentSchema` requires a trimmed reason of 3–500 characters, the same rule as the database check.

## Why this way

- **Hand-written, not generated from Drizzle:** the web app must never depend on `@gym/db`, and the API's shapes are not the tables (a response says `hasLogin`, not `user_id`; an input never contains `org_id`).
- **Reject, don't strip, unknown fields:** stripping hides client bugs and attacks; a 400 with a clear issue list shows them.
- **Errors stay language-neutral:** Zod issues carry codes and paths (`too_small` at `name`). The web app turns them into Bosnian, English or any later language; the API never returns UI text.
- **Same limits in three places, on purpose:** the form (fast feedback), the schema at the API (the real gate) and the database check (the last net) all agree, and the constants live in `LIMITS` so they can't drift apart.

## What could go wrong

| Risk | Covered by |
| --- | --- |
| A float or huge number gets into money | `money` tests |
| A client sets `orgId`, `status` or `takenBy` | `inputs never accept fields the server owns` |
| An impossible date or a timestamp without a time zone | `dates` tests |
| A plan longer than a year, or 101 visits | `plans` tests |
| A storno without a real reason | `storno reason … accepted` |
| Duplicate emails that differ only in case | `trims and lowercases an email` |

## Exercise

Add an optional `notes` field (at most 500 characters, trimmed) to `createMemberSchema` and `updateMemberSchema`, put the limit in `LIMITS`, and add two test cases (500 characters accepted, 501 rejected). Which other two places would need the same limit once members have notes? (Answer: the database `CHECK` and the web form.)
