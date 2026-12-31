# 025 · The offline snapshot

**In one sentence:** `GET /checkins/offline-snapshot` gives the reception PC, ahead of time, the answer a scan *would* get right now for every member who has a card or QR. If the internet drops, the PC can still show green or red by looking the code up, without knowing any rules or secrets (ADR 0009 points 18 and 27).

```mermaid
flowchart LR
  subgraph server[API]
    rows[snapshotRows: credentials · members · packs] --> eval[evaluate() per member, at the DB clock's now]
    eval --> hash[offlineCodeHash: SHA-256 of gym id + code]
  end
  hash --> json[{ gymId, validOn, entries: decision + codeHashes + qrHandleHash }]
  json --> pc[Reception PC keeps it in memory / IndexedDB]
  pc -->|offline scan| lookup[hash the scanned code → find entry → show its decision]
```

## Terms

- **Snapshot:** a copy of the answers at one moment (`generatedAt`). It goes stale: a payment made after it isn't in it. That's why the PC fetches a new one every few minutes, and why sync (the next PR) has the final say.
- **Hash (SHA-256):** a one-way fingerprint. From `9e3c…` you can't read `CARD-0001`. But you can *try* `CARD-0001` and see if it matches, which is how the PC looks codes up, and also why short, guessable codes aren't really hidden.
- **Prefix:** `static:` or `qr:` goes before the value, so a card whose code happens to be the same 11 digits as a QR handle never collides with it. The gym id goes first, so the same code in two gyms gets two different hashes.

## Walk-through

1. **`@gym/shared` › `offlineCodeHash`** uses Web Crypto (`crypto.subtle.digest`), which exists in Node and in browsers. The API and the PC therefore hash the same way with one function.
2. **`checkins.controller.ts` › `snapshot`:**
   - only a paired `reception_pc` may call it. A tablet kiosk is easier to steal, so it doesn't get the member list;
   - `Cache-Control: no-store` keeps the answer out of browser and proxy caches.
3. **`checkins.repository.ts` › `snapshotRows`:** three queries in one `repeatable read, read only` transaction, all scoped to the gym. Repeatable read means every query sees the database as it was at the first one, so a card issued in between can't leave a member half in the snapshot.
   - the gym's **unblocked** credentials;
   - the members who have at least one;
   - their packs that aren't cancelled, with the plan's name and type.
4. **`offline-snapshot.service.ts`** groups the rows by member and calls `CheckinService.evaluate()` for each one, as a scan right now would. The rules stay in one place (rule 5). Repeats are left out, because they depend on when the next scan happens. The service then hashes the codes and picks the pack to show the same way a scan would: the pack the visit comes from, or the paid pack a scan would move to today, with the visits left after the visit.

## Why this way

- **Results, not rules:** copying the rules into the browser would give us two versions that drift apart. Results go stale too, but sync fixes that.
- **Three queries plus grouping in memory, not one query per member:** 1000 members take about 50–150 ms on a laptop. The test warns above 500 ms and fails only at 3 s, because the full test suite runs many files at once and slows everything down. A query per member would still blow past that.
- **SHA-256, not a slow hash (yet):** a fast hash keeps codes from being read at a glance, but anyone with a copied snapshot can try every possible code in seconds, even all 11-digit QR handles. The security review corrected my first estimate here. A slow hash stored once per credential would fix it, and it's a follow-up (ADR 0009 point 27).

## What could go wrong

- **A plain code or QR secret in the answer:** the test checks that the raw response text contains no card code and no QR handle.
- **Another gym's members:** covered by "holds only the gym's own members".
- **A blocked card still opens the door offline:** blocked cards are left out. Covered by "leaves out blocked cards…".
- **Growth:** the snapshot reads every pack that isn't cancelled, from the gym's whole history. For a small gym that's a few thousand rows. If it ever gets slow, only read packs that ended within the last year.

## Exercise

Add the member's `status` (from `members.status`) to each snapshot entry, so the PC can show the status badge offline. Change the shared schema, then the repository query, then the test. Check the response against the schema with `offlineSnapshotSchema.parse` in the test.
