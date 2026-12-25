# 013 · `PATCH /me`: saving each person's language

**In one sentence:** anyone signed in (owner, staff or member) can change their own language. The API saves it on their user row and audits it, so the app, sign-in emails and later notifications all use it, and it survives the next sign-in.

```mermaid
sequenceDiagram
  participant B as Browser (LanguageSwitch)
  participant P as Next proxy
  participant C as MeController
  participant S as MeService
  participant R as MeRepository
  participant DB as Postgres
  B->>P: PATCH /api/v1/me {locale: "en"}
  P->>C: same request (Origin checked, session cookie)
  C->>C: @SignedIn() · zodPipe(updateMeSchema), strict: only locale
  C->>S: update({locale})
  S->>DB: BEGIN
  S->>R: findUserForUpdate(tx)
  R->>DB: select … from users where org_id = $gym and id = $user for update
  S->>S: same locale? → stop, nothing written
  S->>R: setLocale(tx, "en")
  S->>DB: insert audit_log (entity user, before, after)
  S->>DB: COMMIT
  C-->>B: 200 me
  B->>B: saveLocale("en") sets the NEXT_LOCALE cookie, router.refresh()
```

## Terms

- **"Me" route:** a route about the signed-in person, without an id in the path. The user id comes only from the session (`RequestContext.userId`), so there is no id anyone could swap for someone else's.
- **Strict schema:** `z.strictObject` refuses unknown fields. Sending `role` or `id` along with `locale` is a 400, not silently ignored.

## Walk-through

1. `packages/shared/src/schemas/me.ts`: `updateMeSchema` (only `locale`, one of `LOCALES`).
2. `apps/api/src/modules/me/me.controller.ts`: `GET` and `PATCH`, both `@SignedIn()`, so members can use it too.
3. `me.service.ts`: `update` locks the row, returns early if nothing changed, then writes and audits in one transaction. `get` now lives here too, so the controller only does HTTP.
4. `me.repository.ts`: `findUserForUpdate` and `setLocale`, both filtered by `org_id` and the session's user id. `signedInUser()` throws if a route forgot `@SignedIn()`.
5. `apps/web/src/features/account/language-switch.tsx`: it saves to the API first, and only then sets the cookie and re-renders. If saving fails, the language stays and a translated error appears.

## Why this way

- **Save to the account, keep the cookie.** The cookie decides the language before sign-in and on every page load without an API call. The account decides it everywhere else (emails, a new device, the next sign-in). Login already copies the account's language into the cookie, so the two stay in step.
- **API first, then cookie.** If the cookie switched first and the save failed, the screen would show English while the next email came in Bosnian. Saving first keeps them the same.
- **Audit a language change?** Rule 4 says every update is audited. It also answers "who changed this receptionist's language?" at no cost.
- **A small audit snapshot.** The audit log is append-only and never cleaned up, so the `user` snapshot keeps only `id`, `role` and `locale`, not the name and email. A later "delete my data" request then has nothing personal to find there.

## What could go wrong

| Risk | Test |
|---|---|
| Changing another user, or the role | `me.int.test.ts` › changes only the signed-in user, › rejects a role / another user |
| The language saved but emails still in the old one | › sends the next sign-in code in the new language |
| An unchanged language writes an audit row | › writes nothing when the language is already the saved one, `me.service.test.ts` |
| A request from another site | › refuses signed-out visitors and other sites |
| The cookie and the account disagree after an error | `language-switch.test.tsx` › keeps the language and explains when saving fails |

## Exercise

Add an optional `name` change to `PATCH /me`:
1. Use `personNameSchema` in `updateMeSchema` and make both fields optional, but require at least one, like `updateMemberSchema`.
2. Write only the fields that changed (see `changedFields` in `members.service.ts`).
3. Add one integration test that checks the audit row's `before` and `after`.

Then think about this: should a member be able to rename themselves, or only staff? Where would that rule live?
