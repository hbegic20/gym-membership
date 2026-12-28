# 021 · Early renewal of visit packs

**In one sentence:** a member whose visits pack has 2 or fewer visits left can buy a new plan that starts today instead of after the old pack's end date. Because the two packs can now overlap:
- a scan uses whichever pack ends first;
- the member status is worked out the same way a scan reads the packs;
- "the member's latest pack" means the one bought last, so storno and the next renewal still work.

```mermaid
flowchart TD
  pay[Record payment] --> latest{latest pack, bought last}
  latest -->|none| today[starts today · created]
  latest -->|past end + grace days| today
  latest -->|started and ≤ 2 visits left| today
  latest -->|days plan, not started yet, or > 2 visits left| after[starts the day after its end · renewed]
```

```mermaid
flowchart TD
  scan[Scan] --> effect{packs in effect today}
  effect -->|none, later pack paid| move[move the next pack to today · ADR 0009 point 22]
  effect -->|one| use[use it]
  effect -->|two or more| first[use the one that ends first]
  first --> until[paid until = latest end among them]
  first --> quiet[no 'few visits left' warning]
```

```mermaid
sequenceDiagram
  participant P as PaymentsService / ScanService
  participant R as Repository
  participant F as memberStatusFrom
  participant S as memberStatusOn
  P->>R: memberships(member) — every pack of this gym's member
  P->>F: packs + now + today + grace days
  F->>F: membershipsOn — the same pack view evaluate() uses
  F->>S: the deciding pack, ending at the chained paid-until date
  S-->>P: pending · active · expiring · unpaid · frozen
  P->>R: setStatus + audit (same transaction)
```

## Terms

- **Pack in effect:** it has started, isn't past its end date plus the grace days, and isn't a used-up visits pack (ADR 0009 point 22).
- **Overlap:** two packs in effect on the same day. Before this change that only happened by accident; now a pack bought with 2 or fewer visits left on the old one always overlaps it.
- **UUIDv7:** an id whose first 48 bits are the creation time in milliseconds, so sorting ids sorts by creation time. `newId()` in `packages/db` makes them.
- **Tie-breaker:** the second sort key used when the first one is equal (here, start date and then id), so the result never depends on the order rows come back from the database.

## Walk-through

1. **`payments.service.ts` › `record`** reads the latest pack and calls `continuesFrom`. The new helper `runsLow` is true for a pack that has started and has `visitsLeft <= FEW_VISITS_LEFT`, the same constant (2) that the scan's "few visits left" warning uses. A pack that runs low doesn't continue, so the new pack starts today with history `created`. That holds for any new plan, a monthly as well as a visits pack.
2. **`payments.repository.ts` › `latestMembership`** now orders by `id desc` (bought last) instead of `ends_on desc`. `continuesFrom` and the storno check use it. While packs follow one another the two orders agree. With overlap, a 30-day pack bought today can end before an old 60-day pack. Ordered by end date, the old pack would be "latest" and the new payment couldn't be reversed (`STORNO_NOT_LATEST`).
3. **Status:**
   - `refreshStatus` in `payments.service.ts` and `scan.service.ts` no longer looks at one pack. Both call `memberStatusFrom()` (`checkins.service.ts`) with all of the member's packs.
   - `memberStatusFrom()` runs the same `membershipsOn` that `evaluate()` runs and hands the resulting period to `memberStatusOn()`.
   - So if the door would admit the member, the stored status is never `unpaid`. Example: a newer, shorter pack has run out while the old one still has 2 visits.
   - The payments clock now also returns `now`, because `membershipsOn` ignores packs created after the moment it judges.
4. **`checkins.service.ts` › `membershipsOn`** (inside `evaluate()`, CLAUDE.md rule 5):
   - `inEffect` holds the started packs that are in effect, sorted by `byEndThenStart`.
   - `current` is the first of them, the pack that ends first, so its visits are used before they lapse. Before this change it was the newest pack in effect.
   - `longest` is the last of them. The paid-until date chains from it, so an old pack ending in 10 days doesn't make the desk say "expires soon" while a monthly runs for 29 more.
   - `laterPackPaid` is also true when another pack is in effect, so the desk isn't told to sell a renewal that was just sold.
5. **`checkins.repository.ts` › `entryMembership`** takes the id of the pack the visit came from. The desk then shows that pack's name and visits left, not the newest pack's.

## Why this way

- **Soonest-ending first** gives the member the most value: the visits that expire first are used first. We considered newest first, which was the old code. It needs no change, but a member who buys a monthly while 2 visits are left could lose those visits if the old pack ends during the monthly.
- **Status from the door's view, not from one pack.** Our first version computed status from the pack bought last. The security review found that it disagreed with the door: it said `unpaid` while the old pack still admitted the member. One shared pack view means the two can't drift. The cost is reading all of the member's packs (a handful of rows, already read by every scan) instead of one.
- **Bought last, not ends last,** is what "latest" means to the desk ("storno the later payments first"). It needs no new column, because UUIDv7 already sorts by time. `created_at` was the other option, but it is the transaction's start time. Two payments for the same member wait for each other on the member lock, so the one that started first isn't always the one that wrote first. The ids are made at insert time, after the lock.
- **Only started packs run low:** a 2-visit pack bought in advance hasn't been touched yet. Starting the next purchase today would put it on top of the pack that is running now.

## What could go wrong

- **Two API servers with clocks a few milliseconds apart could hand out ids in the wrong order.** A member's payments are serialised on the row lock, and two purchases for one member within milliseconds don't happen at a desk, so we accept it. An import that writes memberships with other ids would break the order; ADR 0009 point 24 says ids must come from `newId()`.
- **A low pack still in its grace days** now gives the new pack a full period from today, plus the leftover visits during grace. Before, the grace days counted against the new pack. That matches what already happened with 0 visits left.
- **Overlapping packs are new territory for the code that reads memberships.** Covered by:
  - `payments.service.test.ts`: the renewal table (1, 2 or 3 visits left; a pack that hasn't started).
  - `payments.int.test.ts`: "keeps the newest pack as the latest…" and "lets the newest payment be reversed…".
  - `checkins.service.test.ts`: "two packs in effect at once".
  - `checkins.service.test.ts` › `memberStatusFrom`: the status cases, including a newer pack that ran out or ended while the old one still counts.
  - `checkins-scan.int.test.ts`: "uses the last visit of an old pack that ends first…" and "keeps a member active when a newer, shorter pack runs out…".
- **A gym that changes `FEW_VISITS_LEFT` changes both the warning and the renewal rule.** That is deliberate: they describe the same moment ("time to buy the next pack").

## Exercise

A member has a 10-visit pack with 2 visits left that ends on 10 January. On 24 December they buy a 12-visit pack valid for 60 days. Write down what `record` returns as `startsOn` and history change, and which pack the next three scans use and how many visits each pack has left after each scan. Then add that case to `checkins.service.test.ts` and check you were right.
