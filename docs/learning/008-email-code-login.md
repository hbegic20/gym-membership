# 008 · Signing in with an email code, and who may call which route

**In one sentence:** a user asks for a 6-digit code, gets it by email in their language, exchanges it for a session cookie, and from then on a global guard turns that cookie into "gym, user, role" for every request and refuses anything the route doesn't allow.

```mermaid
sequenceDiagram
  participant B as Browser (web app)
  participant M as Middleware
  participant BA as Better Auth /api/auth/*
  participant DB as Postgres
  participant E as EmailSender (SMTP)
  participant G as AuthGuard
  participant C as Controller
  B->>M: POST /api/auth/email-otp/send-verification-otp {email}
  M->>M: Origin is the web app? set x-gym-client-ip = req.ip
  M->>BA: rate limit per IP, per email
  BA->>DB: user exists? store hashed code (10 min, 3 tries)
  BA--)E: send code in the user's language (not awaited)
  BA-->>B: { success: true } (same for unknown emails)
  B->>BA: POST /api/auth/sign-in/email-otp {email, otp}
  BA->>DB: check hash, create session
  BA-->>B: Set-Cookie gym.session_token (HttpOnly, SameSite=Lax)
  B->>G: GET /api/v1/me (cookie)
  G->>BA: getSession(headers)
  G->>G: decideAccess(@SignedIn, role) → enter RequestContext
  G->>C: me()
  C-->>B: user + gym
```

## Terms

- **OTP (one-time password):** a short code that works once and expires.
- **Session cookie:** a random token the browser sends with every request. `HttpOnly` means page scripts can't read it; `SameSite=Lax` means other sites can't make the browser send it on a form post.
- **CSRF (cross-site request forgery):** another website making your browser call our API with your cookie. We refuse state-changing requests whose `Origin` isn't our web app.
- **Account enumeration:** finding out which emails have accounts by comparing answers or timing. We answer the same and don't make the request wait for the email.
- **Guard:** Nest code that runs before a route and can refuse it.

## Walk-through

1. `src/http/request-guards.ts`: `originCheckMiddleware` (403 for other origins on POST/PUT/PATCH/DELETE) and `clientIpMiddleware` (sets `x-gym-client-ip` from `req.ip`, replacing anything the client sent).
2. `src/app.ts` mounts Better Auth's handler at `/api/auth/*` before the JSON body parser, because Better Auth reads the body itself.
3. `src/auth/auth-routes.ts`: the allowlist of four Better Auth routes, a request logger for them, and `uniformSignInFailures`, which turns every failed sign-in status into 400.
4. `src/auth/auth.ts` (`createAuth`): Better Auth on our tables via the Drizzle adapter, `emailOTP` with hashed codes and `disableSignUp`, login rate limits from config, the per-email and per-email-and-client limits (`email-throttle.ts`) in a `before` hook that also refuses non-sign-in codes, an `after` hook that makes every failed sign-in body `INVALID_OTP`, and `deliverCode`, which looks up the user's language and sends `signInCodeEmail` without awaiting.
5. `src/email/`: `messages/bs.json` and `en.json`, `emails.ts` (fills `{code}` and `{minutes}`), `email-sender.ts` (`SmtpEmailSender`).
6. `src/auth/access.ts`: the decorators and `decideAccess(rule, role)`, a pure function returning allow / unauthenticated / forbidden / undeclared.
7. `src/auth/auth.guard.ts`: reads the rule, gets the session, calls `decideAccess`, and on allow calls `RequestContext.enter()`.
8. `src/me/`: `GET /api/v1/me` (`@SignedIn`), whose repository filters by `orgId` and `userId` from the context.

## Why this way

- **Codes, not passwords:** gym members forget passwords; a code needs only their inbox, and staff on a shared desk PC don't share a password.
- **Deny by default:** a missing decorator is a 500 in the first test that calls the route, never an open endpoint.
- **Sending from the API for now (ADR 0007):** the worker doesn't exist yet; the `EmailSender` interface means switching to a queue later changes one class.

## What could go wrong

| Risk | Covered by |
| --- | --- |
| Someone learns which emails have accounts | `answers an unknown email exactly like a known one…` |
| Codes are guessed | `kills the code after three wrong tries`, `limits sign-in attempts per client` |
| Error codes reveal accounts (`TOO_MANY_ATTEMPTS`, `OTP_EXPIRED`) | `fails a sign-in for an unknown email exactly like for a known one, on every try and after expiry` |
| Better Auth's other routes (`update-user`, password reset) are used around our rules | `Better Auth routes we do not use` (404), `auth-routes.test.ts` |
| One client locks a user out by using up their codes | `lets the real user ask for a code while one client floods their address` |
| A failed email send logs the address | `email-sender.test.ts` |
| A leaked database reveals codes | `stores only a hash of the code` |
| A code is reused | `accepts a code only once` |
| An inbox is flooded from many IPs | `limits codes per email even when the requests come from many addresses` |
| A forged IP header dodges the limits | `…forged IP headers do not reset the count` |
| Another website acts with a member's cookie | `cross-site requests` tests (other origin, cookie without Origin, `Origin: null`) |
| Production cookies aren't Secure | `sets a Secure, __Secure- prefixed session cookie` |
| A route is open by accident, or a role reaches the wrong route | `access rules` tests, `access.test.ts` |
| A session sees another gym | `puts the signed-in user gym into the request context, never another gym` |

## Exercise

Add `PATCH /api/v1/me` that lets a signed-in user change only their `locale`: a strict Zod schema in `@gym/shared` (`{ locale }`), `@SignedIn()`, an update in `MeRepository` filtered by `orgId` and `userId`, and one integration test that a user can switch to `en` and another that `{ role: 'owner' }` is rejected.
