# 012 · Web foundation: design tokens, languages, the /api proxy and email-code login

**In one sentence:** the web app now has the design system's colours and type as Tailwind classes, Bosnian and English texts picked per person, a light and a dark theme, a typed API client, and a two-step email-code login that sends each role to its own area.

```mermaid
flowchart TB
  B[Browser] -->|GET /admin| P{proxy.ts: session cookie?}
  P -->|no| L[/login/]
  P -->|yes| Lay["(owner)/admin/layout.tsx: requireArea('admin')"]
  Lay -->|GET API_URL/api/v1/me with the cookie| API[(NestJS API)]
  API -->|401| L
  API -->|role may enter| Page[render the admin shell]
  API -->|other role| Home["redirect to ROLE_HOME[role]"]
  L -->|1. POST /api/auth/email-otp/send-verification-otp| Proxy[proxy.ts rewrites /api/* to API_URL]
  L -->|2. POST /api/auth/sign-in/email-otp| Proxy
  Proxy --> API
  L -->|3. GET /api/v1/me, saveLocale, router.replace| Home
```

```mermaid
flowchart LR
  R[request] --> C{NEXT_LOCALE cookie is a supported locale?}
  C -->|yes| Use[use it]
  C -->|no| A{Accept-Language has a supported language?}
  A -->|yes, highest q first| Use
  A -->|no| D[DEFAULT_LOCALE]
```

## Terms

- **Design token:** a named design decision (`accent`, `radius-lg`, `title-1`) stored once in `docs/design-system/tokens.json`. `pnpm --filter @gym/ui tokens` turns it into CSS variables and Tailwind classes (`bg-accent`, `rounded-lg`, `text-title-1`). A test fails if `tokens.css` was edited by hand or not regenerated.
- **Proxy (`src/proxy.ts`):** code that runs before a page or API call (Next 16's new name for middleware). Ours does two things: it forwards `/api/*` to the API, and it sends visitors without a session cookie to `/login`.
- **Same origin:** the browser only ever talks to `localhost:3000` (or the production web domain). Cookies stay first-party and there's no CORS, because the browser never calls the API's address.
- **Server component:** a React component that runs on the server. Ours read the session with `serverApi()`, which calls the API directly and forwards the cookie, before any HTML is sent.
- **Server action (`'use server'`):** a function the browser calls that runs on the server. `saveLocale` validates the locale and sets the `NEXT_LOCALE` cookie.

## Walk-through

1. `packages/ui`
   - `tokens/render-tokens.ts` is a pure function from `tokens.json` to CSS. The output is `src/tokens.css`: light values in `:root`, dark in `[data-theme="dark"]`, and a Tailwind `@theme`.
   - Components: `Button`, `TextField`, `Card` and `StatusBadge`. The UI package holds no texts; labels come in as props.
2. `apps/web/src/proxy.ts` handles the `/api` rewrite and the optimistic session check.
3. `src/i18n/locale.ts` is `pickLocale` (shown above). `request.ts` loads `messages/<locale>.json` for next-intl.
4. `src/features/auth`:
   - `areas.ts` maps each role to its home and lists who may enter each area, using `Record<UserRole, …>` so a new role fails to compile until it's handled.
   - `session.ts` has `getMe` and `requireArea`.
   - `api.ts` makes the Better Auth calls and maps their statuses to `ok | wrongCode | tooManyTries | failed`.
   - `login-form.tsx` is the two React Hook Form steps validated by the shared Zod schemas.
5. `src/features/account`: the shell header with the language select, the theme switch and sign out.
6. `src/lib/api`: `schema.d.ts` is generated from `apps/api/openapi.json` (`pnpm --filter web gen:api`, checked in CI). `client.ts` is for the browser, `server.ts` for server components.

## Why this way

- **Proxy instead of calling the API directly.** Direct calls need CORS, `SameSite=None` cookies or a shared parent domain. The proxy keeps one origin. The cost is one extra hop per API call, and the proxy needs `API_URL` at runtime, not at build time (one Docker image for staging and production).
- **The proxy check is only optimistic.** It only looks at whether a cookie exists. The real check is `requireArea` in each layout, which asks the API who the user is. A forged cookie gets a 401 from the API and a redirect to `/login`.
- **Tokens generated, not copied.** Copying hex values into CSS drifts from the design system. Generating them and testing the output keeps `tokens.json` the single source.
- **The same answer for unknown emails.** The code screen says "if this email has an account". It never reveals whether someone is a member.

## What could go wrong

| Risk | Test or check |
|---|---|
| A missing translation in one language | `messages/messages.test.ts`: same keys, no empty texts, every API error code and status translated |
| The wrong language picked | `src/i18n/locale.test.ts` |
| A member reaching staff pages, or a role with no home | `src/features/auth/areas.test.ts`, plus `requireArea` in every area layout |
| A login form that accepts bad input or hides errors | `src/features/auth/login-form.test.tsx` |
| `tokens.css` edited by hand or stale | `packages/ui/tokens/render-tokens.test.ts` |
| Generated API types out of date | CI step "Web API types match the OpenAPI spec" |
| **Faked client IP behind the proxy.** Next passes on a visitor's own `X-Forwarded-For` unchanged and only sets it when it's missing. If the API trusted it (`TRUST_PROXY=1` with nothing in front of Next), anyone could dodge the login rate limits. Locally `TRUST_PROXY=0` is safe (everyone shares one limit). Production needs a load balancer that sets the header, and a `TRUST_PROXY` value chosen for that setup. | Deploy task: verify with a header echo, as done for this PR |

## Exercise

Add a "Forgot which email you used? Ask reception." line under the email field:
1. Add one key in both `messages/bs.json` and `messages/en.json`.
2. Render it as the `hint` of the email `TextField`.
3. Run `pnpm --filter web test` and see the key test pass.
4. Delete the key from one file, watch the test fail, and say which line in the test catches it.
