import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { createdAt, id, instant, timestamps } from './columns';
import { paymentMethodEnum } from './enums';
import { members } from './members';
import { memberships } from './memberships';
import { organizations } from './organizations';

export const shifts = pgTable(
  'shifts',
  {
    id: id(),
    orgId: uuid()
      .notNull()
      .references(() => organizations.id),
    staffId: uuid().notNull(),
    openedAt: createdAt(),
    closedAt: instant(),
    cashExpectedFeninga: integer(),
    cashCountedFeninga: integer(),
    note: text(),
    ...timestamps,
  },
  (table) => [
    unique('shifts_org_id_id_unique').on(table.orgId, table.id),
    foreignKey({
      name: 'shifts_staff_same_org_fk',
      columns: [table.orgId, table.staffId],
      foreignColumns: [users.orgId, users.id],
    }),
    uniqueIndex('shifts_one_open_per_staff')
      .on(table.orgId, table.staffId)
      .where(sql`${table.closedAt} is null`),
    check(
      'shifts_closed_after_opened',
      sql`${table.closedAt} is null or ${table.closedAt} >= ${table.openedAt}`,
    ),
    check(
      'shifts_counted_when_closed',
      sql`(${table.closedAt} is null) = (${table.cashCountedFeninga} is null)`,
    ),
    check(
      'shifts_counted_cash_not_negative',
      sql`${table.cashCountedFeninga} is null or ${table.cashCountedFeninga} >= 0`,
    ),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: id(),
    orgId: uuid()
      .notNull()
      .references(() => organizations.id),
    memberId: uuid().notNull(),
    membershipId: uuid(),
    amountFeninga: integer().notNull(),
    method: paymentMethodEnum().notNull(),
    takenBy: uuid().notNull(),
    shiftId: uuid(),
    stornoOf: uuid(),
    stornoReason: text(),
    idempotencyKey: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    unique('payments_org_id_id_unique').on(table.orgId, table.id),
    unique('payments_org_id_idempotency_key_unique').on(table.orgId, table.idempotencyKey),
    unique('payments_one_storno_per_payment').on(table.stornoOf),
    foreignKey({
      name: 'payments_member_same_org_fk',
      columns: [table.orgId, table.memberId],
      foreignColumns: [members.orgId, members.id],
    }),
    foreignKey({
      name: 'payments_membership_same_member_fk',
      columns: [table.orgId, table.memberId, table.membershipId],
      foreignColumns: [memberships.orgId, memberships.memberId, memberships.id],
    }),
    foreignKey({
      name: 'payments_taken_by_same_org_fk',
      columns: [table.orgId, table.takenBy],
      foreignColumns: [users.orgId, users.id],
    }),
    foreignKey({
      name: 'payments_shift_same_org_fk',
      columns: [table.orgId, table.shiftId],
      foreignColumns: [shifts.orgId, shifts.id],
    }),
    foreignKey({
      name: 'payments_storno_same_org_fk',
      columns: [table.orgId, table.stornoOf],
      foreignColumns: [table.orgId, table.id],
    }),
    index('payments_org_id_created_at_idx').on(table.orgId, table.createdAt),
    index('payments_org_id_member_id_idx').on(table.orgId, table.memberId),
    index('payments_shift_id_idx').on(table.shiftId),
    check(
      'payments_storno_shape',
      sql`(${table.stornoOf} is null and ${table.stornoReason} is null and ${table.amountFeninga} > 0)
        or (${table.stornoOf} is not null and ${table.stornoReason} is not null and ${table.amountFeninga} < 0)`,
    ),
    check(
      'payments_storno_not_self',
      sql`${table.stornoOf} is null or ${table.stornoOf} <> ${table.id}`,
    ),
    check(
      'payments_storno_reason_length',
      sql`${table.stornoReason} is null or length(btrim(${table.stornoReason})) >= 3`,
    ),
    check(
      'payments_idempotency_key_length',
      sql`length(${table.idempotencyKey}) between 8 and 128`,
    ),
  ],
);
