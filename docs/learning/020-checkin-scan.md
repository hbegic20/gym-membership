# 020 · The check-in scan

**In one sentence:** `POST /checkins/scan` takes the code the USB scanner typed on the reception PC, finds whose card or QR it is in this gym, lets `CheckinService.evaluate()` decide, and saves the check-in together with the visit it used, all in one transaction under the member's row lock.

```mermaid
sequenceDiagram
  participant PC as Reception PC
  participant G as AuthGuard (@DeviceToken)
  participant S as ScanService
  participant R as CheckinsRepository
  participant DB as Database
  PC->>G: POST /checkins/scan {code, idempotencyKey} · gym_device cookie
  G->>G: device → context {orgId, deviceId}
  G->>S: scan(input)
  S->>S: parseScanCode (unreadable → denied, nothing stored)
  S->>R: findCredential (this gym only)
  R->>DB: BEGIN · select credential
  S->>DB: lock member row (FOR UPDATE)
  S->>R: credentialById again (a block that just committed wins)
  S->>R: findByIdempotencyKey (retry → first answer)
  S->>R: clock (now, gym day, grace days) · nearest admitted entry ±120 s · memberships
  S->>S: checkCode (blocked / TOTP t−1..t+1) → evaluate()
  alt repeat
    S-->>PC: repeat + the earlier entry (nothing stored)
  else ok / warn / denied
    S->>R: move later packs · use a visit · history rows
    S->>R: insert check-in · audit (actor = device) · member status
    R->>DB: COMMIT
    S-->>PC: decision + member + pack
  end
```

```mermaid
flowchart TD
  code[scanned code] --> parse{readable?}
  parse -->|no| unknown[denied · no member · nothing stored]
  parse -->|yes| find{credential in this gym?}
  find -->|no| unknown
  find -->|yes| key{idempotency key seen?}
  key -->|same member| replay[first answer again]
  key -->|other member| conflict[409 IDEMPOTENCY_KEY_REUSED]
  key -->|no| rules[evaluate: blocked · expired · repeat · status · visits]
  rules -->|repeat| rep[repeat · nothing stored]
  rules -->|denied| den[check-in stored · no visit]
  rules -->|ok / warn| adm[packs moved · visit used · check-in stored]
```

## Terms

- **Hot path:** code that runs very often and must be fast. A scan should answer in under 300 ms, so the member is greeted before they reach the turnstile.
- **Row lock (`SELECT … FOR UPDATE`):** the transaction holds the member's row until it commits. A second desk scanning the same person waits, then sees the first entry, which makes it a repeat. Payments, credentials and reissue lock the same row, so none of them can interleave with a scan.
- **Idempotency key:** a random id the PC makes once per scan. If the network drops and the PC sends again, the server finds the key and answers with the first result instead of using a second visit.
- **Pure function vs orchestration:** `evaluate()` only decides. `ScanService` gathers the facts, calls it, and writes what it returned. The rules stay in one place (CLAUDE.md rule 5), and the scan, the TV and offline sync will all call the same function.

## Walk-through

1. **Guard.** `@DeviceToken('reception_pc', 'tablet')` puts the device's gym and id into the request context (learning note 018). An entrance screen gets 403.
2. **Parse** (`scan.service.ts` › `scan`). `parseScanCode` (`@gym/shared`) gives a QR (handle + 8 digits), a static code, or invalid. An invalid code returns `UNKNOWN_CODE` without a transaction.
3. **Find the credential** (`checkins.repository.ts` › `findCredential`) by `(org_id, qr_handle)` or `(org_id, code)`. Codes are unique per gym only, so the gym filter is what keeps gym B's desk from ever seeing gym A's member. Unknown → the same `UNKNOWN_CODE`, so a guess and a wrong gym look identical.
4. **Lock the member** with `MembersRepository.findForUpdate`, then **read the credential again** (`credentialById`). The first read happened before the lock: if staff blocked the card or reissued the QR while this scan waited, the second read sees it and the scan is denied. Blocking, reissuing and scanning all lock the member first and the credential second, so they can't deadlock. Then **check the key**: same member, credential and device → `replay`; anything else → 409. The key check comes after the lock so two retries arriving together are served one after the other.
5. **Guessing.** `UnknownCodeLimit` counts unknown codes per device. After 20 in 10 minutes the device gets `429 RATE_LIMITED`, even for real cards, so a stolen device cookie can't walk through 4-digit card codes (each hit would also use a visit). It is kept in memory, per API instance: move it to Redis before running more than one instance.
6. **Facts.** `clock` reads `now()`, the gym's day and the grace days from the database (never the server clock). `checkCode` (`code-check.ts`) says `blocked` before it ever decrypts a QR secret, then checks the TOTP. A secret that can't be decrypted answers `409 QR_UNREADABLE` (reissue the QR) instead of a generic 500. `nearestAdmitted` finds an ok or warn entry within ±120 s using the `(org_id, member_id, at)` index.
7. **Decide** with `evaluate()`. A repeat returns the earlier entry and stores nothing.
8. **Write** (`admit`), in this order:
   - each move updates the pack's dates, with a `corrected` history row and an audit row;
   - the visit runs `visits_left = visits_left - 1 where visits_left > 0`, with a `visit_used` history row and an audit row;
   - then the check-in row and its audit row, with the device as the actor.

   `refreshStatus` recomputes `members.status` with `memberStatusOn`, the same way payments does, so a member's last visit makes them `unpaid` straight away.

## Why this way

- **Unknown codes store nothing.** There is no member to attach a row to, and storing junk scans would fill `checkins` with noise. The trade-off is that the owner can't see "someone tried 50 card codes". If that is needed, a counter or a log line is enough.
- **The device is the actor, not the receptionist.** There's no session lookup on the hot path, and the PC works even with nobody signed in. Overrides and manual check-ins will require a signed-in staff member.
- **Membership queries live in `CheckinsRepository`,** not shared with `PaymentsRepository`. The two need slightly different columns and actors (device vs staff). A shared memberships repository is worth extracting once freezes add a third user.

## What could go wrong

| Risk | Test (`test/checkins-scan.int.test.ts`) |
|---|---|
| A rule gives the wrong colour | › the answer for each situation (active, expiring, grace, expired, frozen, pending, few visits, blocked, old QR) |
| Two desks let one person in twice or use the last visit twice | › lets only one of two desks scanning the same member at once use the last visit (fails if the lock is removed) |
| A network retry uses a second visit | › returns the first answer for a retried idempotency key… (also fails without the lock) |
| A card and the QR let two people in | › answers a second scan of the same member within 2 minutes as a repeat, by card or QR |
| Gym B's desk admits gym A's member | › org isolation block |
| A paying member is turned away after using up a pack | › starts the next paid pack today… |
| The status stays "active" after the last visit | › turns away a used-up pack and marks the member unpaid… |
| A card blocked while a scan waits still lets someone in | › denies a card that was blocked while the scan waited for the member lock (fails without the second read) |
| A stolen device cookie guesses card codes | › stops a device after 20 unknown codes in 10 minutes |
| A broken QR secret gives a useless 500 | › answers QR_UNREADABLE… |
| A scan is too slow | › speed (warns over 300 ms) |

## Exercise

The answer's `membership` shows the pack that decided the entry. Write an integration test for a member with two paid visits packs, where the first one is used up: which pack does the answer show after the scan, and how many visits does it have left? Then read `entryMembership` in `checkins.repository.ts` and explain why it picks that one.
