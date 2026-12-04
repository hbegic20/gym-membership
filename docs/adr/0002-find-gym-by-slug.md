# 0002. Find the gym by slug before login; email is unique across the app

- Status: accepted
- Date: 2026-12-04

## Context

Rule 1 says every query is scoped by `org_id` taken from the request context, never from request input. Some requests arrive before anyone is logged in: self-registration from the poster (`/join`), the email code login, and device check-ins. The API still has to know which gym they belong to. We also have to decide whether an email address is unique per gym or across the whole app.

Options considered: a gym slug in the link, a subdomain per gym, or one gym fixed by an environment variable.

## Decision

- Each gym has a unique, URL-safe `organizations.slug` (for example `bugojno-fit`).
- Public links carry the slug as a query parameter: the poster QR opens `/join?gym=bugojno-fit`. Routes stay the same English paths for every gym.
- Public API routes accept the slug, and one place in the API (the context guard) looks it up and puts the gym's `org_id` into the request context. Repositories never see the slug. An unknown slug returns `ORG_NOT_FOUND` (404).
- After login, `org_id` comes from the session's user. Devices get `org_id` from the `devices` row found by their token hash.
- `users.email` is unique across the whole app (stored lowercase). Login needs only an email. In the MVP one person belongs to one gym.

## Consequences

- Rule 1 still holds: the client sends a name, the server resolves it to `org_id` in one place, covered by a test.
- Works for many gyms without DNS or cookie work; subdomains can be added later on top of the same lookup.
- Slugs are public and guessable, so public routes keep their rate limits and never reveal whether an email exists.
- A person who trains in two gyms can't use the same email in the MVP. Phase 2 (multi-gym SaaS) replaces `users.org_id` with a user-to-gym join table; that change gets its own ADR.
