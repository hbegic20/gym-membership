# 026 · Syncing offline scans

**In one sentence:** when the reception PC is back online, it sends its queued scans to `POST /checkins/sync`. The server judges each one as if it had arrived at its scan time, stores the entry, and keeps a row in `offline_scans` with what the PC showed next to what the server decided, so the owner can see the mismatches (ADR 0009 points 19, 28–31).

```mermaid
sequenceDiagram
  participant PC as Reception PC
  participant C as CheckinsController
  participant Y as OfflineSyncService
  participant S as ScanService.scanIn
  participant DB as Postgres
  PC->>C: POST /checkins/sync {items: [{key, scannedAt, code, shown}…]}
  loop each item, its own transaction
    Y->>DB: offline_scans by key? → replay the stored outcome
    Y->>Y: older than 7 days / in the future? → error, nothing stored
    Y->>S: scanIn(code, key, scannedAt)
    S->>DB: lock member · QR at scannedAt · 120 s around scannedAt · packs that existed then
    S->>DB: check-in (at = scannedAt, offline) · visit · audit · status now
    Y->>DB: offline_scans row (shown, outcome, mismatch) · audit
  end
  C-->>PC: [{key, outcome: {outcome, reason, mismatch} | {error}}]
```

```mermaid
flowchart LR
  shown{PC let them in?} --> m{server let them in?}
  m -->|same answer| ok[mismatch: false]
  m -->|different answer| bad[mismatch: true · owner's list]
```

## Terms

- **Time travel, safely:** every rule that depends on time takes `scannedAt` instead of "now". Examples: whether the QR code was valid, whether the member came in 2 minutes earlier, which day it was, which packs had been bought. The member's status *after* the entry is still worked out for now, because that's what the desk and the lists show.
- **Mismatch:** the PC and the server disagree about letting the person in. A card passed back to a friend is the classic one: the PC showed "ok" twice, and the server says the second was a `repeat`.
- **Append-only table:** `offline_scans` rows are never changed or deleted. Triggers refuse it even for the table owner, and the app's database user has no rights to it (migration 0011).
- **Retry with the same key:** the PC may send the same batch twice, for example when the answer got lost. The first stored row answers again, and nothing is stored twice.

## Walk-through

1. **`@gym/shared`:**
   - `syncCheckinItemSchema` takes `{ idempotencyKey, scannedAt, code, shown }`;
   - `OFFLINE_MAX_AGE_HOURS` is 7 days;
   - `OFFLINE_SHOWN` and `OFFLINE_OUTCOMES` list what the PC can show and what the server can decide.
2. **`packages/db`:** the `offline_scans` table (migration 0010). Check constraints make sure that:
   - `mismatch` really is "admission differs";
   - a check-in is linked exactly when one was stored;
   - a member is set exactly when the code was known.
   Migration 0011 adds the append-only triggers and takes away the rights.
3. **`scan.service.ts`:** `scan()` (online) and sync both call `scanIn(tx, code, key, scannedAt)`. `null` means now. The unknown-code limit stays on `scan()` only.
4. **`offline-sync.service.ts`:** one item at a time, each in its own transaction:
   - the unknown-code limit is checked first, as on `/scan`;
   - an old key is answered from the stored row, but only for the same device, code and time;
   - the age limits are checked, and so is the device's pairing time: a scan can't be older than the desk;
   - `scanIn` runs, then the `offline_scans` row and its audit entry are written. The row keeps a hash of the scanned text, not the code, and the audit entry leaves even the hash out.
   If two syncs of the same scan race, the database's unique key stops the second one. The service catches that and answers from the first.
5. **`checkins.controller.ts` › `sync`:** only a `reception_pc`, and the body goes through `zodPipe`.

## Why this way

- **One scan path:** a second copy of the scan logic for sync would drift from the first. Passing the scan time through keeps the rules in one place (rule 5).
- **Each item in its own transaction:** one bad scan, such as an unreadable QR, doesn't throw away the other 199.
- **A table for every offline scan, not a column on check-ins:** repeats and unknown codes store no check-in, and those are exactly the scans the owner needs to see.

## What could go wrong

- **A QR screenshot replayed offline:** it's judged at its scan time, so it fails. Covered by "checks a QR code at its scan time…". I also broke the rule on purpose to check that this test fails.
- **A card passed back:** covered by "catches a card passed back within 2 minutes…".
- **A pack paid after the scan making the entry look fine:** covered by "ignores a pack bought after the scan…".
- **Double storage on retry or race:** covered by both tests under "retries".
- **Another gym's card:** answers `unknown`, and the row lands in the syncing gym only. Covered by "org isolation".
- **Guessing card codes through sync:** the first version had no limit here. The security review caught it, and 200 guesses per request would have got past the `/scan` limit. Covered by "stops a desk that syncs too many unknown codes…".
- **Card codes leaking to read-only users:** covered by "keeps no card code in the audit log or the offline scan…".
- **Backdating:** a paired desk can still date scans up to 7 days back. That's accepted, and the mismatch list makes it visible (ADR 0009 point 32).

## Exercise

Add `GET /checkins/offline-mismatches` for the owner: the gym's `offline_scans` rows where `mismatch` is true, newest first, with the member's name. Use the partial index `offline_scans_org_id_mismatch_scanned_at_idx`, and write the org-isolation test first.
