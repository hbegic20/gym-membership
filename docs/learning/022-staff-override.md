# 022 · Staff override

**In one sentence:** when the scanner turns someone away, owner or reception can let them in anyway with a reason. `POST /checkins/:id/override` stores a new check-in that points at the denied one. It uses a visit like a normal entry, and it is audited under the staff member's name. The denied row is never changed.

```mermaid
sequenceDiagram
  participant D as Desk (staff session)
  participant C as CheckinsController
  participant O as OverrideService
  participant R as CheckinsRepository
  participant E as EntryRecorder
  participant DB as Postgres
  D->>C: POST /checkins/:id/override {reason, idempotencyKey}
  C->>C: @Roles('owner','reception') · zodPipe(idSchema, overrideCheckinSchema)
  C->>O: override(id, input)
  O->>R: findCheckin (this gym only) → 404
  O->>DB: BEGIN · lock member row (FOR UPDATE)
  O->>R: findByIdempotencyKey → replay or 409
  O->>O: denied? denied today? not already overridden? → 409
  O->>O: evaluate({override: true}) → repeat within 120 s stores nothing
  O->>E: record: moves · visit · check-in row · audit
  O->>E: refreshStatus (memberStatusFrom)
  O->>DB: COMMIT
  O-->>D: EntryResult (ok · staff_override)
```

```mermaid
stateDiagram-v2
  [*] --> denied: scan turned away
  denied --> overridden: staff override today (new row, override_of → denied)
  denied --> denied: override refused (not today, retry, already done)
  overridden --> [*]
  note right of overridden
    one override per denied row
    (unique index on override_of)
  end note
```

## Terms

- **Override:** staff admit someone the rules denied. ADR 0009 points 11, 21 and 26.
- **Append-only table:** rows are only ever added. Triggers refuse `UPDATE` and `DELETE` on `checkins`, so an override can't "fix" the denied row; it adds a second row that points at it (`override_of`).
- **Idempotency key:** a random id the desk creates once per click. A retry with the same key gets the first answer instead of a second entry.
- **Unique index as a backstop:** the service checks "already overridden", and the database refuses a second row with the same `override_of` anyway. If the code check is ever wrong, the database still holds.

## Walk-through

1. **`checkins.controller.ts` › `override`:**
   - `@Roles('owner', 'reception')`: a staff session only, so trainers, members and devices are refused.
   - The id and the body go through `zodPipe` (reason 3–500 characters, trimmed).
2. **`override.service.ts` › `override`**, in one transaction:
   - `findCheckin` reads the denied row in this gym, with its gym day (`at` in the gym's time zone).
   - It locks the member row, the same lock that scans and payments use. Two receptionists clicking at once are therefore handled one after the other: the second one sees the first override and gets `CHECKIN_ALREADY_OVERRIDDEN`.
   - It runs `evaluate()` with `override: true`. The rules stay in one place: the code checks are skipped, the 120 s repeat rule is kept, and the visit is chosen as in a normal entry.
3. **`entry-recorder.ts`**: the write path that was inside `ScanService`, now shared:
   - `record` applies the pack moves, uses the visit, inserts the check-in and audits it. For an override the audit entry includes the reason.
   - `refreshStatus` recomputes the member status.
   - Scan, override and later the screen and offline sync all use it.
4. **`checkins.repository.ts`**:
   - `insertCheckin` now takes the device and the staff member explicitly. An override copies the device from the denied row (where the person stood) and the staff member from the session.
   - `recordHistory` writes `changed_by` and `changed_by_device_id` from the request context: a scan is the device, an override is the user.

## Why this way

- **A new row, not an update:** check-ins are evidence of who came in, and the denied row shows what the rules said. Keeping both tells the owner who overrode what, and why.
- **Same gym day only:** overriding an old denial would record an entry *now* and use a visit for a visit that didn't happen. We considered "no limit" (simpler) and "15 minutes" (strict, but a busy desk misses it).
- **Copy the method and device from the denial:** entry statistics keep "how people come in", and the database checks still hold (a `screen` entry must have a device). The other option was `manual` with no device, which is simpler but loses that information.
- **EntryRecorder instead of a second copy of `admit`:** there are already two callers, and three more are planned (screen, manual, sync).

## What could go wrong

- **Two overrides at once:** the member row lock serialises them and the unique index backs it up. `checkins-override.int.test.ts` › "refuses a second override… also when two arrive at once".
- **An override right after an entry would use a second visit:** `evaluate()` answers `repeat` and nothing is stored. Covered by "answers repeat for a member let in within 2 minutes".
- **Another gym's check-in:** `findCheckin` filters by `org_id` from the context, so the answer is 404, the same as for an id that doesn't exist. Covered by "org isolation".
- **The scan path after the refactor:** `scan.service.test.ts` checks the device and `staffId: null` on every scan, and `checkins-scan.int.test.ts` is unchanged and green.

## Exercise

Add `GET /checkins/:id` for owner and reception. It should return the check-in, and its override if there is one, so the desk can show "let in by Alex, reason: card left at home". Write the org-isolation integration test first.
