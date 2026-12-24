# 0007. Email-code login, access rules and sending email from the API

- Status: accepted
- Date: 2026-12-24

## Context

ADR 0004 put Better Auth on our `users` table. This ADR fixes how login behaves, how every route is protected, and how the sign-in email is sent before the background worker (`apps/worker`) exists.

## Decision

1. **Email one-time codes only** (Better Auth `emailOTP` plugin): 6 digits, valid 10 minutes, 3 wrong tries kill the code, codes are stored **hashed**, and a code works once. `disableSignUp: true`: login never creates a user; staff are added by the owner and members by registration. Only `type: 'sign-in'` codes can be requested or sent.
2. **Only four Better Auth routes are reachable** (an allowlist in front of the handler): send a code, sign in with a code, get the session, sign out. Everything else Better Auth ships (`update-user`, password reset, email verification, `delete-user`, …) answers 404, including routes a future Better Auth version adds. Profile changes go through our own audited, validated `/api/v1/me` routes.
3. **No account enumeration.** A code request for an unknown email gets the same `{ success: true }` and sends nothing. The email is sent **without awaiting it**, so a known email doesn't answer measurably slower than an unknown one; the remaining difference is one extra database round trip on the unknown path, accepted because the per-client limit stops anyone from collecting enough samples to measure it. Every failed sign-in answers `400 { code: 'INVALID_OTP' }`, whether the email is unknown, the code is wrong, expired or tried too often: Better Auth would otherwise answer `403 TOO_MANY_ATTEMPTS` or `OTP_EXPIRED` only for real accounts. An after-hook replaces the body; a small Express wrapper replaces the status, because Better Auth 1.7 keeps the original status when an after-hook replaces an error.
4. **Login rate limits**, separate from the general API limit and configurable: code requests and sign-in tries per client per 10 minutes; codes per email per hour from one client (3) and overall (10). The pair limit stops one client from using up a user's whole quota and locking them out; the overall cap stops many clients from flooding one inbox. Better Auth reads the client IP only from `x-gym-client-ip`, which our middleware overwrites with Express's `req.ip` (so `TRUST_PROXY` decides, and a client can't forge it); by default it would have trusted `X-Forwarded-For` from anyone.
5. **Sessions:** 30 days, renewed daily while used; cookie `gym.session_token` (`__Secure-` prefixed in production), `HttpOnly`, `SameSite=Lax`, `Secure` in production. The cookie cache is off, so a revoked session or changed role takes effect on the next request. The web app calls `/api/auth/get-session` on load, which also refreshes the cookie. A shorter session for staff on shared desk PCs is revisited with the reception screen.
6. **CSRF:** a request that changes something (`POST`, `PUT`, `PATCH`, `DELETE`) is refused with 403 before routing, for both `/api/auth/*` and `/api/v1/*`, when its `Origin` isn't `APP_URL`, or when it sends a cookie with no `Origin` at all (`Origin: null` included). Requests without cookies and without `Origin` (devices, scripts) pass. `SameSite=Lax` is a second layer.
7. **Every route declares access** (`@Public`, `@SignedIn`, `@Roles(...)`, `@AnyStaff`, `@MemberOnly`). The global `AuthGuard` reads the session, refuses with 401 or 403, and on success calls `RequestContext.enter()` with the user's gym, id and role. A route with no declaration answers 500: forgetting the decorator can't open a route.
8. **Email is sent from the API for now** through an `EmailSender` interface (`SmtpEmailSender`, Mailpit locally, Resend's SMTP in production with TLS required). A failed send logs only the SMTP error code, response code and command, never the message (which often contains the address). When the worker exists, only that class changes to "queue an `email.send` job". This is a deliberate, temporary exception to "slow work goes to the worker"; it's acceptable because the send isn't awaited by the request.
9. **Email texts** live in per-locale JSON (`apps/api/src/email/messages/<locale>.json`), typed as `Record<Locale, …>` and tested for matching keys; the code is in the body, never the subject (subjects show on lock screens).
10. **`verifications.id` is `text`** (migration `0003`): code rows still get our UUIDv7, but the first sign-in of a user whose email isn't verified yet takes a short lock row whose id Better Auth derives from the email (base64url), which isn't a UUID. Users, sessions and accounts keep UUIDv7.

## Consequences

- Login needs only an email; members never handle passwords.
- Better Auth's routes return Better Auth's error shape, not ours; the web app uses Better Auth's client for them (ADR 0004). Requests to `/api/auth/*` are logged (method, path, status, duration, request id) by our own small logger, because they bypass Nest.
- The login rate limits are in memory per process, like the general limit; they move to Redis with more than one API instance.
- A failed send is logged (without the address or code) and the user simply asks for a new code.
- Better Auth is pinned to 1.7.31. pnpm's minimum release age refused 1.7.32, which was less than a day old; we keep that policy instead of adding exceptions, and Dependabot proposes newer versions once they're old enough.
- Session tokens are stored as Better Auth issues them; hashing them, or moving sessions to Redis, is revisited in the deploy phase together with secondary storage.
