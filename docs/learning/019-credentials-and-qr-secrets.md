# 019 · Credentials and QR secrets

**In one sentence:** a credential is what a member shows at the door: a rotating QR in the app, a printed card or a key tag. Staff issue and block cards and tags. The member's QR is created the first time the app asks for its secret, and staff can reissue it when a phone is lost (ADR 0009 points 1–5).

```mermaid
stateDiagram-v2
  [*] --> Active: card/tag issued by staff · QR created on the first GET /me/qr-secret
  Active --> Blocked: POST /credentials/:id/block {reason}
  Active --> Blocked: POST /members/:id/qr/reissue (QR only, a new QR becomes Active)
  Blocked --> Blocked: block again (nothing changes, first reason kept)
  Blocked --> Blocked: GET /me/qr-secret answers 409 QR_NOT_ISSUED (no new QR by itself)
  Blocked --> [*]: the code stays taken in this gym for good
```

```mermaid
sequenceDiagram
  participant App as Member app
  participant API as CredentialsService
  participant DB as Database
  App->>API: GET /me/qr-secret (session)
  API->>DB: lock my member row (members.user_id = me) FOR UPDATE
  API->>DB: active QR of this member?
  alt never had a QR
    API->>API: id = newId() · secret = 20 random bytes · handle = 11 random digits
    API->>API: encrypt(secret, orgId:id) → v1.iv.ct.tag
    API->>DB: SAVEPOINT · insert credential (retry if the handle is taken) + audit
  else only blocked QRs
    API-->>App: 409 QR_NOT_ISSUED (ask reception to reissue)
  end
  API->>API: decrypt → base32
  API-->>App: { handle, secret, digits 8, period 30, serverTime } · no-store
  Note over App: the phone computes Q + handle + 8-digit TOTP every 30 s, offline
```

## Terms

- **Credential:** one way a member proves who they are at the door. A member has at most one active credential of each type (`credentials_one_active_per_type`, a partial unique index on rows that aren't blocked).
- **TOTP (time-based one-time password):** a code computed from a shared secret and the current 30-second step. The phone and the server compute the same code without talking to each other. A screenshot stops working within about a minute.
- **Base32:** a way to write bytes with the letters A–Z and the digits 2–7, the usual format for TOTP secrets.
- **AES-GCM and AAD:** encryption that also detects tampering. The *additional authenticated data* (`orgId:credentialId`) isn't secret, but decryption fails if it doesn't match, so a secret copied to another row or gym is useless.
- **Savepoint:** a checkpoint inside a transaction. If one statement fails (a taken handle), only the work since the savepoint is undone, not the whole transaction. In Drizzle it's a nested `tx.transaction(...)`.

## Walk-through

1. **Issuing a card**, `POST /members/:id/credentials` (`credentials.controller.ts`). `@Roles('owner', 'reception')`, and the body goes through the shared `issueCredentialSchema`, which trims and uppercases the code. It refuses `Q` + digits, because a scanner would read that as a broken QR. `CredentialsService.issue` locks the member row (`memberForUpdate`), refuses a second active card with `CREDENTIAL_TYPE_ACTIVE`, inserts, and audits. A code used before, also by a blocked card, hits `credentials_org_id_code_unique`, which `database-errors.ts` turns into `CREDENTIAL_CODE_TAKEN`.
2. **Blocking**, `POST /credentials/:id/block`. The credential row is locked. If it's already blocked it's returned unchanged, so a double click gives one audit row. A database trigger (migration 0009) also refuses to unblock a credential or change its code.
3. **My QR**, `GET /me/qr-secret` (`@MemberOnly()`). `qrSecretForMe` locks the member row found through `members.user_id`, so two tabs opening the app at once are served one after the other and get the same QR. A QR is created only if the member *never* had one (`hasAnyQr`). If staff blocked it (a shared or stolen phone), the app gets `409 QR_NOT_ISSUED` until staff reissue it, otherwise a blocked QR would replace itself on the next app open. `createQr` makes the id first, because the encryption is tied to it, then encrypts 20 random bytes with `QrSecretCipher`. `insertQr` writes the row inside a savepoint and returns `null` if the handle is taken, and the service tries up to three new handles. The response carries `serverTime` from the database clock, so the app can correct a phone whose clock is off.
4. **Reissuing**, `POST /members/:id/qr/reissue`. One transaction under the member lock: block the active QR with the reason, then create a new one. The old secret stops working at the next scan. The active QR is read `FOR UPDATE`, and `block` only updates a row that is still unblocked (`blocked_at is null`). If a staff block runs at the same moment, the first one wins and keeps its reason, and the reissue doesn't audit a second block.
5. **Audit.** Every create and block is audited in the same transaction. The `credential` snapshot holds only `id, memberId, type, code, blockedAt, blockReason, createdAt`, never the secret or the handle.

## Why this way

- **QR created on the first app open.** *Alternative:* staff issue every QR at the desk. That's one more manual step per member, and a new member would see "ask reception" in the app. *Trade-off:* a `GET` writes a row. That's acceptable because it is idempotent per member (one QR, whatever the number of calls) and runs under a row lock.
- **The member row is the lock, for every credential change.** Issue, reissue and the first QR all lock the same row, so they can't overlap for one member. The scan will lock it too, so a reissue and a scan never interleave.
- **Check in the service, constraint in the database.** The service gives a clear error under the lock. The unique index is the backstop: with the service check switched off, the tests still answer `CREDENTIAL_TYPE_ACTIVE`.

## What could go wrong

| Risk | Test |
|---|---|
| A card code is reused after blocking, or by another member | `credentials.int.test.ts` › never reuses a code |
| Two receptionists give one member two cards | › lets two receptionists issue a card to one member at once, but only one wins |
| A blocked QR replaces itself on the next app open | › does not replace a QR that staff blocked, until staff reissue it |
| A block and a reissue at the same time overwrite the first reason | › keeps the first block when a block and a reissue race |
| A QR handle ends up in the logs | `logger.test.ts` (`handle`, `qrHandle` are redacted) |
| Two tabs create two QRs | › creates one QR when two tabs open the app at the same time |
| The secret leaks into the database, audit or staff answers | › stores only ciphertext and never puts the secret…; `credentials.service.test.ts` › creates a QR whose secret is encrypted… |
| The phone computes codes the server refuses | › gives a code computed on the phone that the server accepts |
| A browser caches the secret | › creates my first QR… (checks `Cache-Control: no-store`) |
| A handle collision fails the request | `credentials.service.test.ts` › tries a new handle…; › gives up after three taken handles |
| Gym B sees or changes gym A's credentials | › org isolation block |
| A card printed as `Q` + digits never scans | `schemas.test.ts` › rejects "…", which a scanner would read as a QR code |

## Exercise

Add `GET /me/credentials` for members, listing only their own active cards and tags (no QR) so the app can show "Your key tag: TAG-0042". Reuse `memberOfSignedInUserForUpdate`, but think first: does a read need `FOR UPDATE`? Write the org-isolation test before the code.
