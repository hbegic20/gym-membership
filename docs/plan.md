# Plan · gym-membership (Članarina)

Source of truth for product decisions. Technical details: [architecture.md](architecture.md). Visual rules: [design-system/README.md](design-system/README.md).

## Decisions

We build **Članarina**: membership, payments and check-in for small gyms and clubs, tested first with one real gym in Bugojno.

- **Design:** design A "Svjetlo", light and dark theme (follows the device, manual switch in the menu).
- **Three apps, one codebase:** owner web app (desktop), reception on the desk PC with a USB scanner (tablet kiosk as backup), member app (phone, installable PWA).
- **Languages:** Bosnian (default) and English, both complete from day one. Each user picks their language; emails follow it.
- **Naming:** everything in code is English (repo `gym-membership`, packages `@gym/*`, routes, tables). The brand is "Članarina".
- **Not in the MVP:** online card payments, Apple/Google Wallet passes, door or turnstile control, employee attendance.
- **Backend:** own NestJS API, not Supabase ([ADR 0001](adr/0001-nestjs-api-instead-of-supabase.md)).

## Check-in

A USB 2D (imager) scanner at reception reads the member app's QR code and printed cards or key tags. It acts like a keyboard: it types the code and presses Enter. Laser (1D) scanners can't read phone screens, so buy a 2D imager.

| Method | How it works | Phase |
| --- | --- | --- |
| QR code in the member app | Rotating code (TOTP, 30 s), computed on the phone, works offline | MVP |
| Printed card or key tag | Fixed Code 128 barcode = card number; reception sees the member's photo | MVP |
| Member scans the entrance TV | TV shows a QR that changes every 15 s; the member scans it in the app | MVP |
| Search by name or email | Forgotten phone, no card | MVP |
| Tablet camera kiosk | Backup when there is no scanner | MVP (backup) |
| Apple / Google Wallet pass | Card in the phone wallet | Phase 2 |
| NFC, door or turnstile | Opens only for active members | Phase 3 |

Rules at the door:

1. The API checks the code (rotating QR token or card number).
2. Result: green (active), yellow (expiring soon or grace days), red (unpaid or blocked), teal (new member waiting for activation), with the member's photo.
3. The same code is refused for 2 minutes.
4. If the internet drops, the reception PC checks a cached list of active members and queues scans.
5. Every check-in is saved with time, device and method.

```mermaid
flowchart LR
  A[Member shows QR or card] --> B[USB scanner types code]
  B --> C[Reception PC: POST /checkins/scan]
  T[Member scans entrance TV QR] --> D[Member app: POST /checkins/screen]
  C --> E{CheckinService.evaluate}
  D --> E
  E -->|active| G[Green: enter]
  E -->|expiring / grace| Y[Yellow: enter, remind]
  E -->|unpaid / blocked| R[Red: go to desk]
  E -->|pending| N[Teal: activate at desk]
  E --> S[(checkins + audit)]
  S --> W[Socket event to reception PC and TV]
```

## New members and the installable app

1. The member scans the QR on the poster at reception (or opens the link).
2. Enters name, email, optional phone, accepts the gym rules (the accepted rules version and time are saved on the member); a 6-digit code arrives by email (valid 10 minutes).
3. The app shows their member card: rotating QR + barcode with the member number. Status: pending activation.
4. The app offers to install itself (Android: install prompt; iPhone: Share → Add to Home Screen, shown as steps).
5. Reception scans the code, sees the new member, takes a webcam photo.
6. Reception picks plan and payment method, presses "Activate and record payment": membership + payment in one transaction, confirmation email, the same QR now opens the door.

Behind the scenes: registration creates `members` (status `pending`) and `credentials`; email codes are hashed and expire in 10 minutes; registration is rate-limited (5 per IP per hour); unactivated registrations are deleted after 30 days.

```mermaid
stateDiagram-v2
  [*] --> pending: registers with email
  pending --> active: reception activates + payment
  pending --> [*]: 30 days without activation (purged)
  active --> expiring: 7 days or fewer left
  expiring --> active: renewed
  expiring --> unpaid: end date + grace days passed
  unpaid --> active: payment recorded
  active --> frozen: freeze approved
  frozen --> active: freeze ends
```

PWA: web app manifest (name, 192 and 512 px icons, light and dark theme colours, standalone), service worker caching the app and the QR secret, install button with iPhone steps, Lighthouse PWA check in CI. iPhone notifications only work once the app is on the Home Screen (iOS 16.4+).

Installing, per platform:

| Platform | How | Where we offer it |
| --- | --- | --- |
| Android (Chrome, Samsung Internet) | our own "Install app" button, using the browser's `beforeinstallprompt` event | banner on the gym's public page on phones, `/install`, sheet after registration |
| iPhone / iPad (Safari) | no install button exists; `/install` shows the steps Share → Add to Home Screen → Add | the same three places, with the steps instead of a button |
| Desktop Chrome / Edge | browser install icon | reception PC only |

One app serves every gym: the manifest is generated per gym (`/manifest.webmanifest?gym=<slug>`), so the Home Screen icon shows the gym's name and opens that gym's app. When the app already runs installed (`display-mode: standalone`), no install banner is shown. Designs: [gym page, 3D plan and install screens](https://claude.ai/artifact/LfgLAUUUFfNd9LbZ4A8SjE).

## Reception on a PC

The reception app runs in the browser on the desk PC. Three ways to identify a member, all ending on the same result card: USB scanner (main), member scanning the entrance TV, search by name or email. The result card shows photo, name, plan, paid-until date, visits and debt; for a new member it holds the activation. The right column shows today's numbers, members waiting for activation and the last entries. Hardware for one desk: the existing PC, a USB 2D scanner, a webcam, optionally a TV for the entrance screen.

## Stack and hosting

| Part | Choice | Hosting |
| --- | --- | --- |
| Frontend | Next.js 16 + TypeScript + Tailwind + shadcn/ui, PWA | Vercel Hobby in the pilot; Vercel Pro or Cloudflare once a gym pays |
| Backend | NestJS, REST + OpenAPI, Socket.IO | Render / Koyeb: free with keep-alive ping in the pilot, always-on paid plan in production |
| Database | PostgreSQL + Drizzle | Neon |
| Jobs | Redis + BullMQ worker | Upstash |
| Auth | Better Auth, email one-time codes | open source |
| Email, push, files | Resend, web push, Cloudflare R2 | free tiers |
| CI/CD | GitHub Actions + GitHub Container Registry | free |
| Monitoring | Sentry, Uptime Kuma, structured logs | free / self-hosted |

Development and the pilot are free. Once a gym pays, budget a small monthly cost for always-on API and worker hosting (free hosts sleep, and the first scan of the day would wait 30–60 s). The Oracle VM is a learning sandbox only.

## Features: MVP and later

| Area | MVP | Phase 2 | Phase 3 |
| --- | --- | --- | --- |
| Members | add/edit, photo, plans, freeze, search, Excel export | family plans, discounts | several branches |
| Payments | record cash/card at the desk, history, debt list, storno with reason, shift close | online card payment | subscriptions |
| Check-in | PC reception + USB 2D scanner, entrance TV, rotating QR, cards/tags, photo check, offline queue, tablet kiosk backup | Wallet passes | NFC, door or turnstile |
| Member app | self-registration, install (PWA), QR + barcode, my membership, payment history, gym info, notifications inbox, profile and privacy, language switch, crowd meter | AI coach, class booking | push campaigns |
| Owner app | dashboard, members, payments + shift close, registrations, plans and prices, staff and roles, gym settings, check-in settings, first-time setup, light + dark | reports (PDF) | roles per branch |
| Reminders | email + web push before expiry | Viber / SMS (paid) | win-back campaigns |
| AI | crowd forecast and at-risk rules (no LLM) | monthly AI report, quick payment entry | "Ask your gym" MCP + agent |
| Platform | audit log, backups, monitoring, CI/CD, bs + en | multi-gym SaaS | employee attendance |
| Public gym page | | gym page with machines, prices, hours and "when is it quiet"; 3D floor plan; owner screen for machines and the plan | QR sticker on each machine opening its card |

### Ideas from other apps

Researched in December 2026 (Glofox, PushPress, Gymdesk, Virtuagym, THE Fitness Croatia, Anolla, FitPass). Only ideas that fit small, cash-paying gyms in BiH:

| Idea | Seen in | Phase |
| --- | --- | --- |
| Save which rules version a member accepted and when | Glofox digital waivers | MVP |
| Alert the owner when a member with debt checks in (daily list or live) | Gymdesk | 2 |
| Member self-service: request a freeze, update details | Glofox | 2 |
| One short feedback question after the 10th visit | PushPress GymHappy | 2 |
| More at-risk signals: fewer visits, changed training time, late payment (rules, no ML) | Glofox churn predictor | 2 |
| Visit milestones and streaks in the member app | engagement research | 2 |
| Selling drinks and supplements at reception (check fiscal rules first) | Glofox store, Gymdesk inventory | 2 |
| FitPass visitors as a check-in method, if the gym accepts FitPass | FitPass | 2 |

What sets us apart: Bosnian first, KM and cash, reception that works offline, no plastic card needed, a price for one small gym.

## Database (first version)

Every table carries `org_id`, and every reference between tables includes it, so Postgres rejects cross-gym rows ([ADR 0005](adr/0005-database-guards-and-data-types.md)). Money is integer feninga (`5000` = 50,00 KM).

```mermaid
erDiagram
  organizations ||--o{ users : has
  organizations ||--o{ members : has
  organizations ||--o{ plans : offers
  organizations ||--o{ devices : owns
  organizations ||--o{ shifts : runs
  users ||--o| members : "is (member login)"
  members ||--o{ memberships : holds
  plans ||--o{ memberships : "used by"
  memberships ||--o{ payments : "paid by"
  members ||--o{ payments : makes
  shifts ||--o{ payments : contains
  members ||--o{ credentials : has
  members ||--o{ checkins : makes
  devices ||--o{ checkins : records
  members ||--o{ notifications : receives
  organizations ||--o{ audit_log : records
```

| Table | Key columns | Notes |
| --- | --- | --- |
| organizations | id, slug (unique), name, time_zone, default_locale, settings (grace days, capacity, rules version), next_member_number | one row per gym; slug in public links ([ADR 0002](adr/0002-find-gym-by-slug.md)) |
| users | id, org_id, name, email (unique across the app, lowercase), role (owner, reception, trainer, member), locale | login by email code; also Better Auth's user table ([ADR 0004](adr/0004-better-auth-uses-our-users-table.md)), next to sessions, accounts, verifications |
| members | id, org_id, member_number, user_id, name, phone, photo_url, status, rules_version, rules_accepted_at | member number unique per gym (MBR-0412); status stored and kept current by payments and the nightly job; the current rules version lives in the gym settings |
| plans | id, org_id, name, price_feninga, type (days, visits), length, archived_at | monthly, student, 12 sessions |
| memberships | id, org_id, member_id, plan_id, starts_on, ends_on, visits_left, frozen_until | the "paid until" source of truth; dates are calendar `date` columns ([ADR 0005](adr/0005-database-guards-and-data-types.md)) |
| membership_history | id, org_id, membership_id, change, changed_by, changed_by_device_id, snapshot, changed_at | append-only snapshot after every change |
| payments | id, org_id, member_id, membership_id, amount_feninga, method, taken_by, shift_id, storno_of, storno_reason, idempotency_key, created_at | append-only, enforced by triggers; storno is a new negative row, once per payment; not fiscal receipts |
| shifts | id, org_id, staff_id, opened_at, closed_at, cash_expected_feninga, cash_counted_feninga, note | shift close; one open shift per staff member |
| credentials | id, org_id, member_id, type (qr, card, tag), code, qr_handle, qr_secret, issued_by, blocked_at, blocked_by, block_reason | one active per type per member; codes and handles never reused in a gym, also after blocking; a block can't be undone; QR secret encrypted ([ADR 0009](adr/0009-check-in-codes-devices-and-entry-rules.md)) |
| devices | id, org_id, name, kind (reception_pc, entrance_screen, tablet), token_hash, created_by, last_seen_at, revoked_at, revoked_by | revoked, never deleted; token stored as a SHA-256 hash, unique across the app |
| checkins | id, org_id, member_id, membership_id, credential_id, device_id, staff_id, method, result (ok, warn, denied), reason, visits_left_after, override_of, override_reason, offline, idempotency_key, at, created_at | append-only; an override is a new row pointing at a denied one, once; `at` is the scan time, `created_at` when the server got it; stats, crowd meter, AI |
| notifications | id, org_id, member_id, channel, template, locale, sent_at, status | reminders |
| audit_log | id, org_id, actor_id, actor_device_id, action, entity, entity_id, before, after, at | who changed what; append-only |

## Build plan (12 weeks of evenings)

```mermaid
flowchart TB
  P1["Weeks 1–2 · Foundation<br/>monorepo, Docker, NestJS, Postgres + Drizzle, email login, CI, tokens, bs + en"] -->|gate: API + login run locally and in CI| P2
  P2["Weeks 3–4 · Members and payments<br/>members, plans, memberships, payments, audit log, owner screens"] -->|gate: owner adds a member and records a payment| P3
  P3["Weeks 5–6 · Check-in<br/>reception PC, scanner, rotating QR, cards, photo, offline queue, entrance TV"] -->|gate: works with a real scanner and 10 key tags| P4
  P4["Weeks 7–8 · Deploy and pipeline<br/>staging + production, migrations, Sentry, uptime, backups + restore drill"] -->|gate: restore drill passes, one-command rollback| P5
  P5["Weeks 9–10 · Member app<br/>PWA, registration, QR, status, reminders, at-risk rules"] -->|gate: pilot gym runs on it for 2 weeks| P6
  P6["Weeks 11–12 · Pilot and polish<br/>pilot feedback, accessibility, runbook, case study"]
```

## Risks and legal notes

- **Shared cards and screenshots:** rotating QR, photo on every scan, same code refused for 2 minutes.
- **Internet drops at the desk:** cached member list and queued scans on the reception PC.
- **Privacy (BiH personal data law):** no fingerprints or face recognition; only necessary data; members can export or delete their data; privacy page.
- **Fiscal rules:** the app records payments but does not replace a fiscal cash register; confirm the wording with an accountant before selling it.
- **Free tiers change:** everything in Docker so it can move hosts in an hour.
