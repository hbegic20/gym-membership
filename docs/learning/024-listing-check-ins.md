# 024 · Listing check-ins

**In one sentence:** `GET /checkins` gives owner and reception the gym's check-ins, newest first, a page at a time. Each row carries the member's name and number, so the desk's "recent scans" and later the offline-sync mismatch list can show who it was without a second request per row.

```mermaid
sequenceDiagram
  participant D as Desk / owner app
  participant C as CheckinsController
  participant S as CheckinListService
  participant R as CheckinsRepository
  participant DB as Postgres
  D->>C: GET /checkins?date=2026-12-28&limit=20&cursor=…
  C->>C: @Roles('owner','reception') · zodPipe(checkinListQuerySchema)
  C->>S: list(query)
  S->>S: decodeCursor → afterId (400 if it isn't ours)
  S->>R: list({date, memberId, result, afterId, limit})
  R->>DB: checkins ⋈ members, org_id = context, at in the gym's day, (at, id) < cursor row, limit + 1
  DB-->>R: up to 21 rows
  R-->>S: 20 items + nextAfterId
  S-->>D: { items, nextCursor }
```

## Terms

- **Cursor pagination:** instead of "page 3", the client sends back an opaque token that points at the last row it saw. The next page is "rows before that one". New check-ins arriving while someone scrolls never shift the pages, which `OFFSET` would do.
- **Opaque cursor:** the token is base64 of `{ afterId }`. The client can't read anything useful from it, and the server checks its shape (`decodeCursor`).
- **Tie-breaker:** two check-ins can have the same `at`. Sorting by `(at, id)` and comparing the pair `(at, id) < (…)` means no row is shown twice or skipped.
- **N+1 query:** loading a list and then one more query per row (here, per member). The join gets the names in the same query.

## Walk-through

1. **`@gym/shared` › `checkinListItemSchema`:** a check-in plus `member: { name, memberNumber }`. `checkinListQuerySchema` (date, memberId, result, cursor, limit) already existed.
2. **`checkins.controller.ts` › `list`:** owner and reception only. The query goes through `zodPipe`, so a bad date or limit is a 400 before any SQL runs.
3. **`checkin-list.service.ts`:** turns the cursor into `afterId`, and the next page's last id back into a cursor. It works like `PaymentsService.list`.
4. **`checkins.repository.ts` › `list`:** one query.
   - It filters on `org_id` from the request context.
   - `onDay` turns the gym's calendar day into a UTC range in the gym's time zone, so "28 December" starts at midnight in Sarajevo (23:00 UTC).
   - `after` reads the cursor row's position, scoped to the gym, so another gym's cursor finds nothing.
   - It fetches `limit + 1` rows to know whether there's a next page.

## Why this way

- **A join instead of a member lookup in the web app:** one round trip, and the member's name is always the current one.
- **Cursor instead of offset:** the desk list grows while it's open, and with an offset the same check-in would show up on two pages.
- **No new index:** `checkins_org_id_at_idx (org_id, at)` already matches the filter and the order. Postgres can read it backwards for "newest first". On the small local database it uses a plain scan, because that's cheaper on a few rows. Check the plan on staging once there are thousands of rows.

## What could go wrong

- **The day boundary in UTC instead of Sarajevo:** a check-in at 00:30 would land on the previous day. Covered by `checkins-list.int.test.ts` › "counts the day from midnight in Sarajevo, not UTC".
- **Rows skipped or repeated when several share the same time:** covered by "keeps the order stable for entries at the same moment".
- **Another gym's data:** covered by "never lists another gym's check-ins…" and "finds nothing after a cursor from another gym".

## Exercise

Add an `overriddenBy` field to each list item with the name of the staff member who let the person in (from `staff_id`, only for `staff_override` rows). Write the integration test first, and make sure it stays one query.
