# 0008. Audit entries are written in the same transaction as the change

- Status: accepted
- Date: 2026-12-25

## Context

CLAUDE.md said every create, update and storno is audited "by the audit interceptor". An interceptor runs around the controller: it sees the request and the response, but not the transaction. Written there, the audit row is a second, separate write after the change has committed. If that write fails (lost connection, a deploy restarting the process), the change exists without an audit entry. It also can't see the row's state before the change without reading it again, outside the lock. Plans are the first module that changes data, so the choice had to be made now.

## Decision

1. Services write the audit entry with `AuditLog.record(tx, entry)` **inside the same `db.transaction()`** as the change. Either both are saved or neither is.
2. The entry holds the gym (`orgId`) and the actor (`userId`) from `RequestContext`, never from input, plus `action`, `entity`, `entityId`, and `before` / `after` snapshots of the row as the API returns it.
3. `before` comes from the row locked with `select … for update`, so it is the state the change was decided on.
4. An action that changes nothing (archiving an archived plan, an update with the same values) writes nothing and audits nothing.
5. Snapshots are typed per entity (`AuditSnapshots` in `src/audit/audit-log.ts`), so a module builds the snapshot from its response type instead of passing a database row. `audit_log` is append-only and can't be cleaned up later, so entities with personal data (members) get a snapshot type without contact details or secrets (`email`, `phone`, QR secrets, code hashes); this is checked by the security review.
6. `AuditLog` is global; entities and actions are closed unions, so a typo doesn't create a new kind of entry. `record` throws when the request has no signed-in user, so a guard mistake can't produce entries without an actor.
7. The database already refuses `update`, `delete` and `truncate` on `audit_log` for the API login (migrations 0001 and 0002).

## Consequences

- The audit trail can't miss a committed change, and a failed audit write rolls the change back.
- Each service must remember to call `record`. The integration test of every module checks for an audit row with the actor; an interceptor would have made this automatic, at the price of the guarantees above.
- Reads are not audited. Who viewed what is a separate, later decision (logs, not `audit_log`).
- The worker will need an explicit system actor when it starts writing entries; that is added with the first job that changes data.
