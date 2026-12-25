# 017 · The entry rules

**In one sentence:** `CheckinService.evaluate()` takes the facts about one scan (the code check, the last entry, the member's memberships, today and the grace days) and returns who may come in, why, which visit to use and which packs to move. It is the only place in the app that decides entry (CLAUDE.md rule 5).

```mermaid
flowchart TD
  start([scan]) --> ov{staff override?}
  ov -->|no| code{code blocked or expired?}
  code -->|yes| deny1[denied: code_blocked / code_expired]
  code -->|no| rep{admitted < 120 s from this scan?}
  ov -->|yes| rep
  rep -->|yes| repeat[repeat: nothing stored, no visit]
  rep -->|no| eff{a pack in effect today?<br/>started, within grace, visits left}
  eff -->|no, a later pack is paid, nobody frozen| shift[move later packs to start today]
  eff -->|yes, or nothing paid later| status
  shift --> status[memberStatusOn the deciding pack]
  status -.->|override| so[ok: staff_override<br/>same visit and moves as an entry, if any]
  status -->|pending / frozen / unpaid| denied[denied: member_pending, membership_frozen,<br/>membership_expired or no_visits_left<br/>no visit, no moves]
  status -->|active / expiring| warn{grace days? < 7 days? ≤ 2 visits after?}
  warn -->|yes| w[warn, visit used]
  warn -->|no| ok[ok, visit used]
```

## Terms

- **Pure function:** its result depends only on its inputs, and it changes nothing: no database, no clock, no network. Call it twice with the same facts and you get the same answer. That makes it cheap to test and safe to run anywhere (scan, TV, offline sync, the offline snapshot).
- **Table-driven test:** one `it.each` with a row per case (name, input, expected result), so the test reads like the decision table in ADR 0009.
- **First match wins:** the rules are checked in a fixed order and the first one that applies decides. A blocked card on a frozen membership says *blocked*, not *frozen*.
- **Mutation testing:** deliberately break the code (change `<` to `<=`) and check that a test fails. A test suite that stays green against a broken rule is missing a case.

## Walk-through (`apps/api/src/modules/checkins/checkins.service.ts`)

1. **Code and repeat.** `CODE_DENIALS` maps the code check to a reason, as a `Record` so a new kind of check fails to compile until it's handled. `isRepeat` uses `|at − nearestAdmittedAt| < 120 s`. The absolute value covers offline sync, where a scan from 10:00 can arrive after an online entry at 10:01, which is why the caller passes the admitted entry *nearest* to the scan, not the newest one. An override skips the code check (staff are admitting someone who was denied) but not the repeat check, so overriding an old denial for someone already let in can't use a second visit.
2. **`membershipsOn`** drops cancelled packs and packs bought after the scan (an offline scan replayed later is judged by what was paid then), turns a negative visit count into 0, and sorts by start date, so a caller's mistake can't let anyone in. It takes the latest freeze on *any* pack (`latestFreezeFrom`). It picks the started pack that is *in effect* (`isInEffect`: started, not past its end date plus the grace days, visits not 0). If none is, a later pack is paid and nobody is frozen, every later pack shifts back by the same number of days so the next one starts today. These are the `moves` (ADR 0009 point 22). `paidUntilFrom` follows only packs that continue without a gap, so a member in grace days with a pack starting in three weeks still gets the grace warning.
3. **`decide`** asks `memberStatusOn()` from `@gym/shared` for the status of the pack that decides the entry, with its end date stretched to the end of the paid chain (so a member who already renewed gets no "expiring" warning). That is the same function the payments flow and the nightly job use, so a member can't be "active" in one place and "unpaid" in another. Denials and warnings then follow the ADR's order, with the details the reception screen shows (`daysLeft`, `daysOverdue`, `graceDaysLeft`, `frozenUntil`, `endsOn`).
4. **`visitFrom`** takes a visit from `current` only when it's a visits pack with at least one left. A denied entry or a repeat never returns a visit or moves (`turnedAway`), because the database refuses a denied row with `visits_left_after`.
5. **An override** always returns `ok` with `staff_override` (the database requires that reason on an override row) and takes the visit and moves exactly like a normal entry would (ADR 0009 point 21).

## Why this way

- **Pure, with the caller gathering the facts.** The scan endpoint will read the memberships and the last entry under the member's row lock, check the TOTP, then call `evaluate`. *Alternative:* rules in SQL, or written into each path (scan, TV, sync). The rules would then exist three times and drift apart. *Trade-off:* the caller must pass correct facts (memberships not cancelled, ordered by `startsOn`), and the scan PR's integration tests have to check that.
- **Status from `memberStatusOn`, not `members.status`.** The stored status is updated by payments and the nightly job, so it can be a few hours old. Computing it at scan time costs nothing extra, because the memberships are read anyway.
- **Moves are returned, not applied.** The function stays pure. The scan applies the moves in the same transaction as the check-in and writes history and audit rows, like any other membership change.

## What could go wrong

| Risk | Test (`checkins.service.test.ts`) |
|---|---|
| A rule is missing or in the wrong order | › one row per rule of the decision table; › the first rule that matches wins |
| Off by one at 120 s, 7 days or the last grace day | › edges (119 s / 120 s, 8 / 7 / 6 days, last grace day, the day after) |
| A gym with 0 grace days turns away a member on their pack's last day as "expired" | › says no visits left, not expired, on the last day of a used-up pack with no grace days |
| A paying member is turned away after using up the old pack | › a used-up pack starts the next paid pack today |
| A pack that started early loses its "few visits" warning | › warns about few visits on the pack it just started |
| A denied entry uses a visit | › never stores a denied entry with a visit or a move |
| An override has a reason the database rejects | › staff override (always `staff_override`) |
| A used-up pack in its grace days lets the member in free | › turns away a used-up pack in its grace days |
| An expired pack followed by a paid future pack lets the member in free, or uses the expired pack's visits | › starts the paid pack today when the days plan before it ran out with a gap; › never takes a visit from a pack that ended past its grace days |
| A frozen or cancelled pack is used or moved | › turns away a frozen current pack…; › …the pack that would start is frozen; › …whose used-up pack is frozen…; › …whose later pack is frozen…; › ignores cancelled packs |
| An offline scan replayed after a purchase uses the new pack | › ignores a pack bought after the scan |
| A gap between packs hides the grace warning | › warns about the grace days when the next pack leaves a gap |
| Packs arrive in the wrong order and one moves into the past | › gives the same answer whatever order the packs arrive in |
| An override uses a second visit for someone already in | › answers repeat inside the 120 s window |
| The function changes its input | › evaluate is pure |

The security review blocked the first version of this function, and its second pass found more (freezes on other packs, offline replays after a purchase). Most rows above the last one were added because of those two passes. Its main point: a pure function is only as safe as the facts it is given, so it shouldn't assume the caller sorted, filtered or checked them. It also found a bug in the shared `memberStatusOn`: it checked the grace days before "0 visits left", so a used-up pack in its grace days counted as `expiring`. The order is now fixed for payments and the nightly job too. Two more rows came from mutation testing: changing `>` to `>=` in the "expired" check, and always treating a later pack as paid, both left the first tests green.

## Exercise

Add a rule: a member may enter at most twice a day (a gym setting `maxEntriesPerDay`, default no limit).
1. Which fact does `evaluate` need that it doesn't get today, and who will supply it?
2. Where in the order does it go: before or after the repeat check? Before or after the status?
3. Add the rows to the tables first, then the code. Which existing `CheckinReason` would you *not* reuse, and what has to change in `packages/shared` and the database for a new reason?
