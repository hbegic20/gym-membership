# apps/web (Next.js 16, App Router)

## Next.js 16
- Next 16 changed APIs and conventions (for example `src/proxy.ts` replaces middleware, `cookies()` and `headers()` are async). It ships its docs in `node_modules/next/dist/docs/`: read the relevant guide before using a Next API.
- `/api/*` is proxied to the API by `src/proxy.ts` at runtime (`API_URL`), so the browser only talks to the web origin and the session cookie stays first-party. Server components call the API directly with `serverApi()`, forwarding the cookie.
- `agentRules` and `experimental.agentUpgrade` are off in `next.config.ts`: agent instructions live in these CLAUDE.md files.

## Routes
Route paths are English and the same in every language (no locale prefix; the language comes from the user's preference).
- `src/app/(public)` /join (register), /login, /install
- `src/app/(member)/app` member PWA: /app (home), /app/check-in, /app/activity, /app/membership, /app/profile
- `src/app/(reception)/reception` desk PC, /reception/screen (entrance TV), /reception/tablet
- `src/app/(owner)/admin` owner app: members, members/[id], payments, registrations, check-in, plans, staff, settings, assistant
Middleware protects each group by role. Members can never reach `/admin` or `/reception`.

## Structure
- `src/features/<domain>/` components, hooks and queries that belong together (members, payments, checkin, registration…). Pages in `app/` stay thin: they compose features.
- `src/lib/api/` generated client (do not edit by hand; run `pnpm --filter web gen:api`).
- UI components come from `@gym/ui`. Don't restyle them per page; add a variant in `packages/ui` if needed.

## Conventions
- Server data: TanStack Query hooks named `useMembers`, `useRecordPayment`… in `features/*/api.ts`. Mutations invalidate the affected queries.
- Forms: React Hook Form + `zodResolver(<shared schema>)`. Every input has a visible label; errors come from the schema.
- Styling: Tailwind with design-system tokens only (source: `docs/design-system/tokens.json`) (`bg-surface`, `text-muted`, `border-border`, `rounded-lg`). No hex colours, no arbitrary values unless the design system lacks a token (then add the token).
- Theme: next-themes with `data-theme` (system / light / dark). Check every new screen in both themes.
- Text: next-intl with one file per locale in `messages/` (`bs.json`, `en.json`, …), every key in every file. Use `useTranslations()` / `getTranslations()`; never hard-code text, including `aria-label`, `alt`, `title` and placeholders. Status words and formats exactly as in the design system README for each language. Never branch on a specific locale in components.
- Language switch: `<LanguageSwitch>` in the member profile, staff menu and owner settings; it saves `users.locale` and the cookie.
- Layouts must survive English and Bosnian text lengths (Bosnian is often 20–30% longer): no fixed-width buttons or labels.
- Statuses always render with `<StatusBadge>` (dot + word), never colour alone.
- Touch targets ≥ 44px. Member screens must work at 360px wide. Reception must fit 1366×768 with no scrolling and keep the scan field focused.
- Destructive actions go through `<ConfirmDialog>`; money actions require a reason.

## PWA and offline
- Serwist service worker caches the app shell. The member QR is computed on the device (TOTP, 30 s) from the stored secret.
- Reception: `useScanner()` treats fast keyboard input ending in Enter as a scan. Offline scans go to IndexedDB and sync via `POST /checkins/sync`.

## Testing
- Component tests with Vitest + Testing Library for logic-heavy components.
- Playwright e2e for: register → activate → scan; payment → shift close; role protection. Run the main flows in every supported locale, and axe on each page.
- A unit test checks that every `messages/<locale>.json` has exactly the same keys.
- End-to-end tests live in `apps/e2e` (Playwright + axe). They run on `main` after merge and from the Actions tab ("End-to-end" → Run workflow). Locally: `pnpm services:up && pnpm --filter db reset && pnpm build && pnpm test:e2e`. Tests find elements by their real text from `messages/<locale>.json` (`t(locale, key)` in `apps/e2e/support/i18n.ts`) and run once per locale in `LOCALES`. Sign-ins take turns per email (`oneSignInAtATime`), because a new code cancels the previous one.
