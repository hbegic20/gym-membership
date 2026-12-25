# 014 · Plan names in the payment history

**In one sentence:** `GET /api/v1/payments` now returns each payment's plan name, read with two joins in the same query, so the member's history can say "Monthly · 24. 12. 2026. · 10:15 · Gotovina" instead of only the amount, date and method.

```mermaid
erDiagram
  payments }o--o| memberships : "(org_id, membership_id)"
  memberships }o--|| plans : "(org_id, plan_id)"
  payments {
    uuid org_id
    uuid id
    uuid membership_id "null: no plan name"
    uuid storno_of "a storno shares membership_id"
    int amount_feninga
  }
  memberships {
    uuid org_id
    uuid id
    uuid plan_id
  }
  plans {
    uuid org_id
    uuid id
    text name "shown as typed"
  }
```

## Terms

- **Join:** reading rows from several tables in one query by matching columns. A **left join** keeps the payment even when nothing matches; the plan columns are then `null`.
- **Composite key:** a key made of two columns. Here `(org_id, id)`: a membership is found by its gym *and* its id, never by the id alone.
- **N+1 query:** one query for the list, then one more per row (for example to look up each plan). Twenty rows would mean twenty-one round trips to the database.

## Walk-through

1. `packages/shared/src/schemas/payment.ts`: `paymentListItemSchema` is `paymentSchema` plus `planName: string | null`, and `paymentListSchema` uses it. `paymentSchema` itself is unchanged, because the record and storno responses and the audit snapshots use it.
2. `apps/api/src/modules/payments/payments.repository.ts`, `list()`: the same query as before, with
   `leftJoin(memberships, memberships.org_id = payments.org_id and memberships.id = payments.membership_id)` and
   `leftJoin(plans, plans.org_id = memberships.org_id and plans.id = memberships.plan_id)`, selecting `plans.name` as `planName`. The `where` still starts with `payments.org_id = <gym from RequestContext>`, and the order (`created_at desc, id desc`), the `limit + 1` and the cursor are untouched.
3. `payments.service.ts` passes the items through; `openapi.json` and `apps/web/src/lib/api/schema.d.ts` were regenerated.
4. `apps/web/src/features/payments/payment-history.tsx`: the caption joins the plan name, date, time and method with ` · `, and leaves the plan out when it is `null`.

## Why this way

- **Join now, or copy the name onto the payment?** A copy (`payments.plan_name`) would freeze the name as it was on the day of the sale, which is what a receipt needs. It costs a migration, a backfill of old rows and a second place where the name lives. The join needs no schema change and reads what the database already knows. **Trade-off:** if the owner renames "Monthly" to "Monthly (old price)", old payments show the new name too. For a history screen that is acceptable; if the gym ever needs the name as sold (fiscal receipts, exports), add the column then.
- **Join on the gym too.** The foreign keys are composite (`memberships_plan_same_org_fk`, `payments_membership_same_member_fk`), so the database already refuses a membership or plan from another gym. Joining on `org_id` as well matches those keys, lets Postgres use the `(org_id, id)` unique indexes, and keeps the query safe even if a key were ever dropped.
- **One query, not N+1.** The plan name arrives with the payment rows, so a page of 20 is still one round trip.
- **A storno needs nothing special.** It is written with the same `membership_id` as the payment it reverses, so the join finds the same plan.

## What could go wrong

| Risk | Test |
|---|---|
| The wrong plan, or none, for a payment or its storno | `payments.int.test.ts` › names the plan of each payment and of its storno |
| A payment without a membership disappears from the list (an inner join would drop it) | › leaves the plan name empty for a payment without a membership |
| One gym sees another gym's plan names | › org isolation › names only the gym's own plans in its list |
| The join breaks the order or the cursor | › lists a member's payments and stornos newest first and pages them |
| The schema or the screen forget the field | `schemas.test.ts` › list items; `member-detail.test.tsx` › shows the plan name as typed and leaves it out when there is none |

The isolation test checks the `where` clause. It can't catch someone dropping `org_id` from the joins, because the composite foreign keys make a cross-gym membership or plan row impossible in the first place. Those keys are the real guarantee, so never drop them.

## Exercise

Show the plan name in the storno dialog ("Reverse 50,00 KM for Monthly?"):
1. `StornoDialog` takes a `Payment`; change it to take a `PaymentListItem`.
2. Add the plan name to the question in every `messages/<locale>.json`, with a variant for a `null` plan.
3. Extend the storno test in `member-detail.test.tsx`.

Then think about this: if the gym needed the plan name exactly as it was when the payment was taken, which table would you change, and what would the migration do with the payments that already exist?
