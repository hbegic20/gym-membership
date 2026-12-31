# 0009. Check-in codes, devices and entry rules

- Status: accepted
- Date: 2026-12-25

## Context

Check-in (weeks 5–6) is the hot path: under 300 ms, at a desk with a USB 2D scanner that types like a keyboard, on an entrance TV, on a tablet, and sometimes without internet. `plan.md` describes the methods (rotating QR, cards and key tags, scanning the TV) but not what a code looks like, how a device proves which gym it belongs to, which rule wins when several apply, or how offline scans stay consistent with "entry rules live only in `CheckinService.evaluate()`" (CLAUDE.md rule 5). These choices shape the `credentials`, `devices` and `checkins` tables, so they are fixed before the first migration.

## Decision

**Codes**

1. **Member QR is a rotating TOTP** (RFC 6238): HMAC-SHA1, 30 s step, 8 digits; the server accepts steps t−1, t and t+1. The payload is `Q` + an 11-digit handle + the 8-digit code, 20 characters in total. Digits plus `Q` only, because a USB scanner types through the PC's keyboard layout and the BiH QWERTZ layout swaps `Y`/`Z` and moves most punctuation; digits and `Q` come out the same on every layout. The handle identifies the credential, not the member, and is not the member number.
2. **Cards and key tags carry a static code** printed on them, matching `^[0-9A-Z-]{4,32}$`, unique per gym and **never reused**, also after it is blocked, so a found old card can't open someone else's membership.
3. **One active credential per type per member** (QR, card, tag). Blocking one doesn't touch the others. Reissuing a QR blocks the old credential and creates a new one with a new secret and handle.
4. **The member number is never an entry code.** It is shown as text for people (`MBR-0412`), but it is sequential and easy to guess, so the scan endpoints don't accept it. (This replaces the "barcode with the member number" in `plan.md`.)
5. **QR secrets are encrypted at rest** with AES-256-GCM and `QR_SECRET_KEY` (32 bytes, base64, in `.env.example`). Ciphertext format `v1.<iv>.<ct>.<tag>`; the additional authenticated data is `orgId:credentialId`, so a secret copied to another row or gym fails to decrypt. The `v1` prefix leaves room for key rotation. The member app gets its secret once from `GET /me/qr-secret` and computes the code on the phone, offline.

**Devices**

6. **Reception PCs, entrance screens and tablets get a device token:** 32 random bytes, stored only as a SHA-256 hash in `devices.token_hash`, sent as the HttpOnly cookie `gym_device`. The token gives the request its gym and device id (ADR 0003); it reaches check-in routes only. The owner creates and revokes devices; a revoked token answers 401 on the next request.
7. **Device actions are audited.** `audit_log` gets `actor_device_id`, set alongside or instead of the user, so a scan made by a device has an actor (ADR 0008 point 6 is extended to accept a device actor).
8. **The entrance TV shows a QR with an HMAC screen token** on a 15 s step; steps s and s−1 are valid. The member scans it in the app, which calls `POST /checkins/screen` with its session, so the member is known from the session and the screen from the token.

**Entry rules**

9. **Rules live only in `CheckinService.evaluate()`, a pure function** (inputs in, decision out; no database, no clock). The status comes from `memberStatusOn` (`packages/shared`), computed fresh at scan time, not read from `members.status`.
10. **Decision table, first match wins:**

    | # | Situation | Result | Stored |
    | --- | --- | --- | --- |
    | 1 | unknown code | denied | nothing |
    | 2 | credential blocked | denied | yes |
    | 3 | QR outside the accepted steps (screenshot) | denied | yes |
    | 4 | an admitted entry for the same **member** within 120 s | repeat: "Already checked in at hh:mm" | nothing, no visit used |
    | 5 | pending (not activated) | denied, teal: activate at the desk | yes |
    | 6 | frozen | denied | yes |
    | 7 | past end date + grace days | denied | yes |
    | 8 | visits plan with no visit left | denied | yes |
    | 9 | within grace days | warn (yellow), visit used | yes |
    | 10 | fewer than 7 days left | warn | yes |
    | 11 | 2 or fewer visits left after this entry | warn | yes |
    | 12 | otherwise | ok (green) | yes |

    Row 4 is per member, not per code, so a card and the QR of the same person can't be used for two people within two minutes.
11. **Staff override.** Owner and reception can admit a denied entry with a reason of at least 3 characters. The override is a new, audited check-in row with `override_of` pointing at the denied one; the denied row is never changed.
12. **"Today" is the gym's day:** the database clock in `organizations.time_zone`. For an offline scan it is the gym's day of the scan time.
13. **Visits are used only on ok and warn**, in the same transaction as the check-in, with a `membership_history` row `visit_used` and an audit entry.
14. **Renewal rule change:** a visits pack bought while the current one has 2 or fewer visits left starts today instead of after the old end date, so a member with one visit left never waits for the old pack's end date. This changes the rule in learning note 011 and `continuesFrom` in `apps/api/src/modules/payments/payments.service.ts` (today: only a pack with 0 visits left starts a new one today). It is implemented in a later PR, with tests first.

**Concurrency and storage**

15. **`checkins` is append-only**, like payments: triggers reject `UPDATE`, `DELETE` and `TRUNCATE`, and the migration revokes those rights from `gym_app` (ADR 0005 point 11).
16. **Scans for one member are serialised on the member row lock** (`select … for update`), like payments, so two desks scanning the same member at once can't both pass the 120 s rule or both use the last visit.
17. **Every scan has an idempotency key**, unique per gym, created once by the device or app; a retry returns the first result.

**Offline**

18. **The server evaluates, the PC only looks up.** `GET /checkins/offline-snapshot` runs `evaluate()` for every member and sends the **results** (keyed by QR handle and card or tag code), not the rules or the secrets. While offline, the reception PC looks a scan up in the snapshot, shows that result and queues the scan in IndexedDB.
19. **`POST /checkins/sync` re-runs `evaluate()` for each queued scan at its scan time**, each in its own transaction with its own idempotency key. The server has the final say; scans where its result differs from what the PC showed are listed for the owner. This keeps the rules in one place: no second copy in the browser to drift.

**Entrance TV privacy**

20. The TV shows only the **first name and the colour**. A denied entry shows only "Please go to reception": no reason, no amount owed, nothing a person standing behind the member could read.

**Decided later (2026-12-25)**

21. **An override uses a visit** the same way a normal entry would: from the pack in effect (a frozen visits pack with 5 left uses one), or from the next paid pack, which then starts today as in point 22. The person did train, and the audit log shows who let them in. With nothing to use (no membership, a days plan, a used-up pack with nothing paid after it, a pack past its grace days), the override uses none. An override is always stored as `ok` with the reason `staff_override`. It skips the code checks but not the 120 s rule: an override of someone already let in answers `repeat`, so no second visit is used.
22. **A used-up pack never makes a paying member wait.** A pack is *in effect* when it has started, isn't past its end date plus the grace days, and isn't a used-up visits pack; cancelled packs don't count. If no pack is in effect and a later pack is already paid, the entry is admitted: the next pack and every pack after it move to start today, each keeping its length, and the visit comes from the moved pack. `evaluate()` returns the moves; the scan applies them in its transaction with a `membership_history` row `corrected` each, like any other membership change. A freeze on any pack (until today or later) denies the entry and stops packs from moving, because a freeze belongs to the member, not to one pack. A pack bought after the scan time is ignored, so an offline scan replayed later is judged by what was paid when it was made. For an offline scan the moves use the gym day of the scan, so the pack starts on the day it was first used. Point 14 makes this rarer by starting a pack bought with 2 or fewer visits left today, but a pack bought with more left can still run out before its end date.

**Decided later (2026-12-28)**

23. **Point 14 covers any new plan, not only a visits pack,** and only looks at a pack that has started: a member with 1 visit left who buys a monthly plan starts it today too, and a pack bought in advance never makes the next one start today. Two packs can now be in effect at once. **A scan then uses the pack that ends first** (then the one that started first), so leftover visits are used before they lapse; the paid-until date is the latest end among the packs in effect, and the "few visits left" warning stays off while another pack is in effect.
24. **"The member's latest pack" is the one bought last** (highest id; ids are UUIDv7, made by `newId()` after the member row lock), not the one with the latest end date. The storno order ("storno the later payments first") and the start of the next renewal use it. With overlapping packs a new pack can end before the old one, and ordering by end date would make its payment impossible to storno. Every membership row must keep a UUIDv7 id from `newId()`: an import or backfill with other ids would break this order.
25. **The member status follows the same packs as the door.** `memberStatusFrom()` (next to `evaluate()`) picks the period with the same rules as a scan: the pack in effect that decides, with the paid-until date chained across packs, the latest freeze on any pack, and the next paid pack when nothing is in effect. It passes that period to `memberStatusOn()`. Payments, storno and scans all use it, so a member the door admits is never stored as `unpaid`.
26. **An override is for a denial of today** (the gym's day, `organizations.time_zone`); an older denial answers `CHECKIN_NOT_OVERRIDABLE`. Overriding last week's denial would record an entry now and use a visit for a visit that didn't happen. The override row copies the method, credential and device of the denied row (where the person stood) and takes `staff_id` from the session; the audit entry and the membership history name the staff member, not the device.

**Decided later (2026-12-31)**

27. **The offline snapshot holds hashes, not codes, and goes only to a `reception_pc`.** Each card or tag code and each QR handle is sent as SHA-256 of `<gym id>:static:<code>` or `<gym id>:qr:<handle>` (`offlineCodeHash` in `@gym/shared`); the PC hashes what it scans the same way to look it up. Blocked credentials and members without one are left out, so offline they read as unknown (online they answer `code_blocked`). Tablets don't get it: a kiosk is easier to steal and its offline mode isn't decided. **What the hash protects:** it keeps codes from being read at a glance. It doesn't stop someone with a copied snapshot from trying every possible code, because the gym id is in the snapshot and SHA-256 is fast: all 11-digit QR handles take seconds on one graphics card, and so do short tag numbers and common RFID numbers (10 digits). Staff can already see card codes in a member's profile, so the added risk is a stolen PC, whose saved snapshot survives revoking the device. A slow hash (PBKDF2 or scrypt), computed once per credential when it's issued and stored with it, would close this at about 50 ms per offline scan on the PC; it needs a migration and is a follow-up.
28. **Every synced offline scan is kept in `offline_scans`**, append-only: the device, the scan time, what the PC showed and what the server decided (including `repeat` and unknown codes, which store no check-in), with a link to the check-in when one was stored. The owner's mismatch list reads the rows where the two differ.
29. **A queued scan may be synced for 7 days.** Older ones answer `SYNC_ITEM_TOO_OLD`, ones more than 5 minutes in the future `SYNC_ITEM_IN_FUTURE`; the PC keeps them listed for the owner.
30. **The snapshot has no repeat information**, because a repeat depends on when the next scan happens. A member let in online and scanned again offline within 2 minutes sees "ok" on the PC; sync answers `repeat`, and it shows up as an expected mismatch.
31. **Sync runs the same scan path as `/scan`**, only at the scan time: the QR code, the 120 s rule, the gym day and which packs existed are all judged at `scannedAt`, while the member's status afterwards is judged now. A **mismatch** means the PC and the server disagree on admission: the PC let someone in (`ok` or `warn`) and the server didn't (`denied`, `repeat`, `unknown`), or the other way round; `ok` against `warn` is not one. The sync answer per scan is `{ outcome, reason, mismatch }` or an error code, so a retry can be answered from the `offline_scans` row alone. Offline scans are code scans only for now; an offline manual check-in comes with the manual check-in itself.
32. **Sync is guarded like `/scan`.** The unknown-code limit (20 per device per 10 minutes) counts synced unknown codes too; once it trips, the rest of the batch answers `RATE_LIMITED`. A scan dated before the device was paired is refused as `SYNC_ITEM_TOO_OLD`. `offline_scans` keeps a SHA-256 of `<gym id>:<scanned text>` instead of the code, and the audit entry leaves even that out, because `readonly` can read `audit_log`. A key is replayed only for the same device, code and time; a key already used by an online scan is refused. **Accepted risk:** a paired desk can backdate scans up to 7 days, so a QR photographed once stays usable offline for that long, and static cards can be entered at chosen past times. The mismatch list and the `offline` flag on check-ins make this visible; a per-member cap on offline entries is a possible follow-up. A double tap offline is flagged as a mismatch like a passed-back card, because the server can't tell them apart. A pack cancelled (stornoed) after an offline scan doesn't count for that scan, so the scan is listed as a mismatch: judging packs by their cancel time would also let an online scan that races a storno use the cancelled pack.

## Open

- Library approvals: QR rendering (member app and TV), a camera QR decoder (tablet kiosk, member scanning the TV), socket.io.
- The exact "few visits left" threshold for row 11 and point 14; 2 for now, in one shared constant (`FEW_VISITS_LEFT`).

## Consequences

- A scanner on any keyboard layout reads every code the same way, and a screenshot of a QR stops working within about a minute.
- A stolen database dump doesn't reveal QR secrets or device tokens: secrets need `QR_SECRET_KEY`, tokens are hashes. Losing `QR_SECRET_KEY` means reissuing every QR, so it is backed up with the other production secrets.
- The PC can't check a TOTP offline (it has no secrets), so during an outage a QR is matched by its handle only. A replayed screenshot is caught at sync and shows up in the owner's mismatch list; this is the accepted price of keeping secrets and rules off the PC.
- Computing status fresh on every scan costs one membership read inside the member lock; the indexed `members.status` stays for lists and the nightly job.
- A repeat scan writes nothing, so check-in statistics count people, not scanner beeps.
- The `audit_log` actor becomes "user or device"; `AuditLog.record` and its tests change with the check-in module.
