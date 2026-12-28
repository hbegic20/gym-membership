# 011 · Payments: renewal, member status and storno

**In one sentence:** reception records a payment for a member and a plan. The API turns it into a membership period ("paid until"), works out the member's new status and audits everything in one transaction. A mistake is fixed with a storno, a new negative payment that also cancels the period, never by changing or deleting the original.

```mermaid
sequenceDiagram
  participant B as Desk (reception)
  participant C as PaymentsController
  participant S as PaymentsService
  participant R as PaymentsRepository
  participant M as MembersRepository
  participant DB as Postgres
  B->>C: POST /payments {memberId, planId, amountFeninga, method, idempotencyKey}
  C->>S: record(input) after zodPipe + @Roles('owner','reception')
  S->>DB: BEGIN
  S->>M: findForUpdate(member) — the member row is locked until COMMIT
  S->>R: findByIdempotencyKey — seen before? answer the first result
  S->>R: planForSale — 404 / 409 archived / 409 amount ≠ price
  S->>R: clock — today and grace days from the database, in the gym's time zone
  S->>R: latestMembership — not cancelled, bought last
  S->>R: insertMembership + recordHistory (created or renewed)
  S->>R: insertPayment — takenBy and the open shift come from the server
  S->>DB: audit payment + membership
  S->>M: setStatus if memberStatusOn(...) changed, audited
  S->>DB: COMMIT
  C-->>B: 201 {payment, membership, member}
```

```mermaid
flowchart TB
  A{latest period?} -->|none| P[pending]
  A -->|yes| F{frozen until today or later?}
  F -->|yes| FR[frozen]
  F -->|no| O{days past the end date}
  O -->|more than grace days| U[unpaid]
  O -->|1 … grace days| E[expiring]
  O -->|not ended| V{visits plan with 0 visits left?}
  V -->|yes| U
  V -->|no| L{fewer than 7 days left?}
  L -->|yes| E
  L -->|no| AC[active]
```

```mermaid
stateDiagram-v2
  [*] --> created: first payment, or a payment after the grace days
  [*] --> renewed: payment while running or within grace (starts the day after the old end)
  created --> cancelled: storno of its payment
  renewed --> cancelled: storno of its payment
```

## Terms

- **Membership period:** one row in `memberships` per payment, from `starts_on` to `ends_on` (calendar dates). A member's "paid until" is the latest `ends_on` of the periods that aren't cancelled.
- **Grace days:** days after the end date when the member still gets in (yellow) and a renewal still continues from the old end date. They are in the gym settings, 3 by default.
- **Idempotency key:** a random id the desk creates once per "Record payment" click. Sending the same request again (a double click, or a retry after a timeout) returns the first result instead of charging twice. The same key with a different body is refused (`409 IDEMPOTENCY_KEY_REUSED`).
- **Storno:** the accounting way to undo: a new payment with the opposite amount, pointing at the original (`storno_of`), with a reason. The original row is never touched.
- **Pure function:** a function that only uses its inputs: no database, no clock. `memberStatusOn` is one, so it can be tested with a table of dates and reused by the nightly job and check-in.
- **Row lock (`for update`):** while one transaction holds the member's row, another payment or storno for the same member waits, so both never read the same "latest period".

## Walk-through

1. **Database**
   - `0006_visit_validity_and_cancelled_memberships.sql`: `plans.valid_days` (required for visit plans, backfilled with 60), `memberships.cancelled_at`, and the history change `cancelled`.
   - `0007_storno_check_without_row_lock.sql`: see "What could go wrong".
2. **Shared**
   - `membership-status.ts` (`memberStatusOn`) holds the status rules.
   - `schemas/payment.ts`: `startsOn` is gone from the input (the server decides). Adds `membershipSchema`, `recordedPaymentSchema` and `paymentListSchema`.
   - `memberSchema.paidUntil`, and new error codes.
3. **`payments.controller.ts`:** three routes for owner and reception.
4. **`payments.service.ts`**
   - `record` follows the diagram. The start date is the day after the old end if `daysBetween(oldEnd, today) <= graceDays` and the old period is a days plan, hasn't started yet, or has more than `FEW_VISITS_LEFT` (2) visits left; otherwise today. A member with 2 or fewer visits left shouldn't wait weeks for the old pack's end date (changed in learning note 021, ADR 0009 points 14 and 23). The end date is `start + length − 1` for a days plan, or `start + validDays − 1` with `visitsLeft = length` for a visits plan.
   - `storno` checks, in this order:
     - The payment exists in this gym (404).
     - A retry with the same key gets the first result.
     - The payment isn't a storno itself (422).
     - Reception may only storno their own payment of today (403).
     - The payment isn't already stornoed (409).
     - It belongs to the member's latest period (409).

     Then it inserts the negative row, cancels the period, and recomputes and audits the status.
5. **`payments.repository.ts`:** every query filters on `org_id` from the request context.
   - `takenOn` is the payment's day in the gym's time zone, computed in SQL.
   - `clock` reads `now()` from Postgres, never the API server's clock.
   - The day filter turns "25 Dec in Sarajevo" into a UTC range, so `payments_org_id_created_at_idx` can be used.

## Why this way

- **One period per payment.** Updating one row's end date would be shorter, but then a storno couldn't tell which days it is undoing. With one row per payment, the payment, its period and its history line up 1 : 1. The cost: "paid until" is a `max()` over the member's periods, but a member has a handful.
- **Lock the member, not the plan or the gym.** All the rules ("what is the latest period", "is it already stornoed") are about one member, so locking that row makes two receptionists queue for the same member while other members are untouched.
- **Replay instead of a bare 409 for a retried key.** The desk can't tell "my request failed" from "my request worked but the answer got lost". Answering the original result makes a retry safe. The database unique `(org_id, idempotency_key)` is the backstop.
- **The amount must equal the price.** If the owner changes a price while the desk has the old one on screen, the payment is refused with the current price instead of being recorded at the wrong amount. Discounts will be their own feature, with a reason.
- **Storno the latest period first.** If January could be stornoed while February (which started after January) stays, February's dates would be wrong. Refusing keeps every period consistent. The cost: undoing an old payment means undoing the newer ones first.
- **Status computed and stored.** Payments and stornos store the new status at once. The nightly job (later) will use the same `memberStatusOn` to move members to expiring and unpaid as days pass.

## What could go wrong

| Risk | Test |
|---|---|
| A double click or a retry charges twice | `payments.int.test.ts` › records one payment when the same request is sent twice at once |
| Two payments for one member overlap | › chains two different payments for one member sent at once |
| Wrong start or end date at the grace boundaries | › continues from the old end date within the grace days …, `payments.service.test.ts` (table), `membership-status.test.ts` |
| A new visits pack waits behind a used-up one | › starts a new visits pack today when the old pack has no visits left |
| Charging a stale price | › refuses an amount that is not the price and says the price |
| Double storno, or a storno of a storno | › allows one storno per payment, also when two arrive at once, › refuses to storno a storno |
| Reception reverses a colleague's or an old payment | › who may storno |
| The day list uses UTC midnight | › counts the day from midnight in Sarajevo, not UTC |
| Another gym's member, plan or payment | › org isolation |
| **The storno trigger needed a privilege the API doesn't have.** The trigger from `0001` locked the original with `for key share`, which requires UPDATE on `payments`, and `gym_app` has none by design. Every storno failed with "permission denied". The db tests ran as the table owner, so nobody noticed until the first real storno through the API. `0007` drops the lock: the foreign key already guarantees the original exists, and payments can't be changed or deleted. | `schema.int.test.ts` › can record a storno … without extra privileges, and every storno test in `payments.int.test.ts` |

## Exercise

Add `GET /members/:id/memberships`, which returns the member's periods newest first, including cancelled ones, for the member detail screen:
1. Add a schema in `packages/shared`.
2. Add a repository query filtered by `org_id` and `member_id`.
3. Add a route with `@Roles('owner', 'reception')`.
4. Write one integration test that pays twice, stornos once, and checks the order and the `cancelledAt` values.
5. Write one org-isolation test.
