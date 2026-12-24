## What

## Why this way

## Look closely at

## How to test

## Checklist

- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass
- [ ] Every query is scoped by `org_id` from the request context (API and database changes)
- [ ] Money is integer feninga; no payment is deleted or updated in place
- [ ] New UI text is in both `bs.json` and `en.json`
- [ ] No secrets, emails or codes in code, tests or logs
- [ ] Learning note added for backend changes
