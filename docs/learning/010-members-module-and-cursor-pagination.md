# 010 · The members module: member numbers, search and cursor pagination

**In one sentence:** reception and the owner add, find, read and edit the gym's members. Each new member gets the gym's next member number (MBR-0001, MBR-0002…) and starts as `pending` until their first payment. The list is sorted by name and loaded one page at a time, and every change is audited in the same transaction.

```mermaid
sequenceDiagram
  participant B as Browser (reception)
  participant G as AuthGuard
  participant C as MembersController
  participant S as MembersService
  participant R as MembersRepository
  participant A as AuditLog
  participant DB as Postgres
  B->>G: POST /api/v1/members {name, phone}
  G->>G: @Roles('owner', 'reception')? enter RequestContext
  G->>C: create(input)
  C->>C: zodPipe(createMemberSchema)
  C->>S: create(input)
  S->>DB: BEGIN
  S->>R: nextMemberNumber(tx)
  R->>DB: update organizations set next_member_number = next_member_number + 1 where id = $gym returning next_member_number - 1
  Note over R,DB: the gym row stays locked until COMMIT, so a second receptionist waits here
  S->>R: insert(tx, {name, phone, memberNumber, status: pending})
  S->>A: record(tx, {action: create, before: null, after})
  S->>DB: COMMIT
  C-->>B: 201 member
```

```mermaid
flowchart TB
  Q["GET /members?q=…&status=…&cursor=…&limit=2"] --> V{zodPipe: query valid?}
  V -->|no| E400[400 VALIDATION_FAILED]
  V -->|yes| D{cursor given?}
  D -->|yes| DC{decodeCursor: base64url JSON with afterId?}
  DC -->|no| E400
  DC -->|yes| W["where (lower(name), id) > (select lower(name), id of member afterId in this gym)"]
  D -->|no| W0[start from the first row]
  W --> F
  W0 --> F["where org_id = $gym · status = $status · q matches name, email, phone digits or member number"]
  F --> O["order by lower(name), id · limit 3 (limit + 1)"]
  O --> M{3 rows came back?}
  M -->|yes| N["return 2 rows + nextCursor = id of row 2"]
  M -->|no| L["return the rows + nextCursor: null (last page)"]
```

## Terms

- **Cursor pagination:** instead of "page 3" (`offset 100`), the client sends back a marker of where the last page ended, and the next query starts after it. Rows added or removed meanwhile don't make pages repeat or skip a member, and Postgres doesn't have to read and throw away the first 100 rows.
- **Cursor:** our marker is `{ afterId }`, the id of the last member on the page, turned into JSON and then into URL-safe base64 (`base64url`). It is opaque: clients only send it back, never read or build it. The query looks up that member's name to know where to continue.
- **Tie-breaker:** two members can both be called "Sam Smith". Sorting by name alone would leave their order undefined, so a page boundary between them could skip or repeat one. Sorting by `(lower(name), id)` gives every row a unique position.
- **Row comparison:** `(a, b) > (x, y)` in SQL means "a > x, or a = x and b > y". It is exactly "after this position" in that sort order.
- **Expression index:** `members_org_id_name_idx` is on `(org_id, lower(name), id)`, the same expressions the query filters and sorts by, so Postgres can read members of one gym already in order.
- **Counter row:** `organizations.next_member_number` holds the number the next member will get. Updating it locks the gym's row until the transaction ends.

## Walk-through

1. `packages/shared/src/schemas/member.ts`: `createMemberSchema` and `updateMemberSchema` (name and phone only, strict, so `status` or `memberNumber` → 400), `memberListQuerySchema` (`q`, `status`, `cursor`, `limit` 1–100, default 50), and the new `memberListSchema` `{ items, nextCursor }`. `errors.ts` gets `MEMBER_NOT_FOUND`.
2. `packages/db/src/schema/members.ts` + migration `0005_member_name_order.sql`: the name index.
3. `apps/api/src/modules/members/members.controller.ts`: four routes, all `@Roles('owner', 'reception')`, every input through `zodPipe`.
4. `members.service.ts`:
   - `list` decodes the cursor (`validation/cursor.ts`, checked with a Zod schema) before any query, and encodes the next one.
   - `create` takes a number, inserts the member as `pending` and audits, all in one transaction.
   - `update` locks the member, keeps only the fields that really differ (no write and no audit entry if nothing changed), updates and audits.
5. `members.repository.ts`:
   - `list` builds one query. `q` matches the name and the linked login's email (`ILIKE`, with `%` and `_` escaped so they mean themselves), the phone digits ("61987654" finds "+387 61 987-654"), and the member number ("412", "MBR-0412").
   - `hasLogin` is `user_id is not null`.
   - `nextMemberNumber` is the counter update shown above.
6. `apps/api/src/audit/audit-log.ts`: `member` added to the entities that can be audited, with the `Member` type as its snapshot.

## Why this way

- **A counter row, not `max(member_number) + 1`.** Two receptionists running `max + 1` at the same moment both read 41 and both try 42, and one fails on the unique constraint. A Postgres `sequence` doesn't fit either: it is global, not per gym, and it leaves gaps when a transaction rolls back. The counter row gives each gym 1, 2, 3 with no gaps. The cost: adding members to one gym happens one at a time for the few milliseconds of the transaction, which is nothing at a gym desk. It's tested with 10 parallel creates.
- **Status starts as `pending` and PATCH can't change it.** Status follows from payments, freezes and the nightly job, so letting staff type it would let it drift from the money. The first payment (next module) moves the member to `active`.
- **Cursor over offset.** Offsets are simpler but repeat or skip rows while reception adds members, and get slower deeper in the list. The cost: no "jump to page 7". For a member list, search plus "load more" is what staff use anyway.
- **Plain `ILIKE`, no trigram index (`pg_trgm`) yet.** One gym has hundreds to a few thousand members, so scanning them with the `org_id` index takes well under a millisecond. A trigram index makes `%text%` fast for very large tables, at the cost of an extension and slower writes. Add it if a gym ever has tens of thousands of members.
- **Only the id goes in the cursor, not the name.** The first version put `{ name, id }` in it, and the security review caught two problems. First, a 120-character name in č/ž/đ made the cursor longer than the 200-character limit on `cursor`, so the list couldn't page past that member. Second, base64 is not encryption, so the member's name was readable in URLs and proxy logs. Now the query looks up the position with a subquery on the primary key. The cost is one extra indexed lookup per page.
- **A forged cursor is harmless.** It only says where to start inside the caller's own gym. The subquery and the main query both filter on the `org_id` from the session, so another gym's id finds no position and returns an empty page.

## What could go wrong

| Risk | Test |
|---|---|
| Gym B lists, finds, reads or edits gym A's members | `members.int.test.ts` › org isolation (search by name, phone and number too) |
| Two members get the same number, or numbers mix across gyms | › gives ten members added at once ten different numbers in a row, › numbers members 1, 2, 3 in each gym on its own |
| Pages repeat or skip members, also with equal names | › sorts by name … without gaps or repeats, › pages members who share a name by id |
| `%` or `_` in a search matches everything | › treats % and _ in a search as plain characters |
| Staff set a status or member number by hand | › refuses to change the status / the member number, and the shared schema tests |
| A change without an audit entry, or an empty change that writes one | › changes the name and audits before and after, › writes no audit entry when nothing really changed |
| Trainers or members read phone numbers | › keeps trainers, members and signed-out visitors out |
| A broken cursor reaches the database | `cursor.test.ts`, `members.service.test.ts` › refuses a cursor it did not write |
| A long name breaks paging, or names leak into URLs | › pages past a member with the longest name in letters with diacritics, `members.service.test.ts` › keeps names out of the cursor |

## Exercise

Add an optional `notes` field to members (max 500 characters, e.g. "knee injury, no squats"):
1. Add a column in `schema/members.ts` and generate a new migration.
2. Add the field to `createMemberSchema`, `updateMemberSchema` (nullable, to clear it) and `memberSchema`.
3. Add it to `memberColumns` in the repository.
4. Write one integration test that sets notes, clears them with `null`, and checks the audit row's `before` and `after`.

Then think about this: should `q` search the notes too? What would that reveal, and to whom?
