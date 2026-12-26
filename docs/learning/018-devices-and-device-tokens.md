# 018 · Devices and device tokens

**In one sentence:** a reception PC, entrance TV or tablet proves which gym it belongs to with a random token in the `gym_device` cookie. The owner creates the token by adding the device in that device's own browser, the database keeps only its hash, and routes marked `@DeviceToken()` accept it instead of a signed-in user (ADR 0009 points 6–7).

```mermaid
sequenceDiagram
  participant O as Owner (signed in on the desk PC)
  participant API as API · DevicesController
  participant G as AuthGuard
  participant DB as Database
  O->>API: POST /devices {name, kind}
  API->>API: newDeviceToken() → 32 random bytes
  API->>DB: insert devices (token_hash = SHA-256) + audit_log, one transaction
  API-->>O: 201 Device · Set-Cookie gym_device=<token>; HttpOnly
  Note over O: the owner signs out; the device cookie stays
  O->>G: GET /devices/current (Cookie gym_device)
  G->>DB: find device by SHA-256(token), not revoked
  G->>G: context.enter({ orgId, deviceId }) · renew the cookie
  G->>API: DevicesService.current()
  API-->>O: 200 { device, gym }
```

```mermaid
stateDiagram-v2
  [*] --> Active: owner creates it on the device (cookie set)
  Active --> Active: any device request (last_seen_at, cookie renewed)
  Active --> Revoked: owner revokes it (audited once)
  Revoked --> Revoked: revoke again (nothing changes)
  Revoked --> [*]: next request answers 401 DEVICE_NOT_PAIRED
```

## Terms

- **Token:** a long random secret that works like a key. Whoever has it acts as the device. Here it is 32 random bytes (256 bits), written as 43 base64url characters.
- **Hash (SHA-256):** a one-way fingerprint of the token. The database stores only the fingerprint, so a stolen backup can't be used to pretend to be a device. A password needs a slow hash because people pick guessable passwords. A random 256-bit token can't be guessed, so a fast hash is enough.
- **HttpOnly cookie:** a cookie that JavaScript in the page can't read, so a script injected into the page (XSS) can't steal the token.
- **`__Host-` prefix:** in production the cookie is called `__Host-gym_device`. Browsers accept a cookie with that name only if it is Secure, has `Path=/` and no `Domain`, so another subdomain (a preview deploy, a marketing site) can't plant a fake one.
- **Guard:** Nest code that runs before a route and decides whether the request may go on. Ours is `AuthGuard`, and every route must declare a rule for it.
- **Idempotent:** doing it twice has the same effect as doing it once. Revoking twice gives one revoke and one audit row.

## Walk-through

1. **Pairing**, `POST /devices` (`apps/api/src/modules/devices/devices.controller.ts`). `@Roles('owner')` lets only owners in. `DevicesService.create` makes the token with `newDeviceToken()` (`src/auth/device-token.ts`). In one transaction, `DevicesRepository.insert` stores `hashDeviceToken(token)` with the gym and the owner as `created_by`, and `AuditLog.record` writes the audit row. The controller puts the token only in the cookie (`setDeviceCookie`), never in the JSON body. `@Res({ passthrough: true })` lets the controller set a cookie while Nest still sends the return value.
2. **A device request**, for example `GET /devices/current`. The global `AuthGuard` sees the `device` rule and calls `enterAsDevice`. It reads the cookie with `readCookie`, checks its shape with `isDeviceToken`, and looks it up with `PairedDevices.findActiveByTokenHashAcrossGyms` (`src/auth/paired-devices.ts`). A missing, unknown or revoked token answers `401 DEVICE_NOT_PAIRED`, and the guard clears a cookie that didn't work so the browser stops sending it. A device of the wrong kind (`@DeviceToken('entrance_screen')` called by a desk PC) answers `403 FORBIDDEN`. Otherwise the guard writes `orgId` and `deviceId` into `RequestContext` and renews the cookie.
3. **The one lookup without `org_id`.** Every other query filters by the gym in the context. This one can't, because the token is what tells us the gym, just as a session tells us a user's gym. The method name says "AcrossGyms" so a reviewer notices it, and `token_hash` is unique across the app.
4. **`last_seen_at`** is updated only when it is more than a minute old (`seenRecently` is computed in SQL with the database clock). Otherwise a busy desk scanner would write to the `devices` row on every beep.
5. **Revoking**, `POST /devices/:id/revoke`. `findForUpdate` locks the row (`SELECT … FOR UPDATE`), so two owners clicking at once are served one after the other. The second one sees `revokedAt` is set and returns without writing. A database trigger (migration 0009) also refuses to un-revoke a device or change its token.
6. **Audit actor.** `AuditLog.record` now writes `actor_id` from the user and `actor_device_id` from the device, and refuses a change with neither. Device creation and revocation are done by the owner. The next task's check-ins will be audited with the device as the actor.

## Why this way

- **Pair by creating the device in its own browser.** *Alternative:* a short pairing code typed on the device. That is nicer for TVs, but it needs a new column, a migration, a strict rate limit and another endpoint, and it opens a guessing window. *Trade-off:* the owner signs in once on each device. Moving a device means revoking it and adding it again, because a token never changes.
- **Cookie, not a header.** The browser sends the cookie on its own, it can't be read by page scripts, and it goes through the web app's `/api` proxy like the session cookie. *Alternative:* keep the token in `localStorage` and send a header. Any XSS could then read it.
- **Renew on every device request.** Browsers keep a cookie for at most 400 days. Renewing in the guard means a device that keeps being used never expires, even a TV that never reloads.

## What could go wrong

| Risk | Test |
|---|---|
| The token leaks through the API or the database | `devices.int.test.ts` › never returns the token in the body and stores only its hash; `devices.service.test.ts` › stores only the hash… |
| A revoked device keeps working | `device-token.int.test.ts` and `devices.int.test.ts` › DEVICE_NOT_PAIRED on the first request after revoking |
| A staff session passes as a device | › does not accept a staff session in place of a device token |
| A device reaches owner routes | › does not let a device token reach the owner routes |
| Gym B sees or revokes gym A's device | › org isolation block |
| Two owners revoke at once and audit twice | › keeps one revoke when two owners revoke at the same time |
| A TV is the wrong kind of device for a route | › refuses a device of a kind the route does not allow |
| A subdomain plants a device cookie | `device-token.test.ts` › uses the __Host- prefix in production |
| A response logs the token in `Set-Cookie` | `logger.test.ts` › hides the cookies a response sets |
| A session of gym A and a device of gym B mix | `devices.int.test.ts` › keeps a session of one gym and a device of another apart |
| A route reads `@Req()` without validation | `route-rules.int.test.ts` (only a passthrough `@Res()` is allowed) |

## Exercise

Add `POST /devices/:id/rename` for owners. Add a strict `renameDeviceSchema` (`name` only) in `packages/shared`, then the route, a service method that locks the row, returns early when the name is the same, and audits an `update`, and an integration test showing that another gym gets `DEVICE_NOT_FOUND`. Which database trigger lets you change `name` but not `kind`?
