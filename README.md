# gym-membership · Članarina

Membership, payments and QR check-in for small gyms. Bosnian and English.

- **Owner web app:** members, payments and shift close, registrations, plans, check-in settings, reports
- **Reception:** desk PC with a USB 2D scanner, entrance screen, new-member activation, offline queue
- **Member app (PWA):** self-registration by email, rotating QR code, membership status, history

**Stack:** Next.js 16 · NestJS · PostgreSQL + Drizzle · Redis + BullMQ · Socket.IO · Tailwind + shadcn/ui · Vitest · Playwright · Docker · GitHub Actions

## Run locally

```bash
cp .env.example .env
docker compose -f docker/docker-compose.yml up -d
pnpm install
pnpm --filter db migrate && pnpm --filter db seed
pnpm dev
```

Web: http://localhost:3000 · API: http://localhost:4000/api/docs · Mail: http://localhost:8025

## Docs

- `docs/adr/` architecture decisions
- `docs/learning/` how each part works, with diagrams
- `CLAUDE.md` rules for the coding agent
