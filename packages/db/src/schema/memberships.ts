import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { createdAt, id, instant, timestamps } from './columns';
import { devices } from './devices';
import { membershipChangeEnum } from './enums';
import { members } from './members';
import { organizations } from './organizations';
import { plans } from './plans';

const calendarDate = () => date({ mode: 'string' });

export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    orgId: uuid()
      .notNull()
      .references(() => organizations.id),
    memberId: uuid().notNull(),
    planId: uuid().notNull(),
    startsOn: calendarDate().notNull(),
    endsOn: calendarDate().notNull(),
    visitsLeft: integer(),
    frozenUntil: calendarDate(),
    cancelledAt: instant(),
    ...timestamps,
  },
  (table) => [
    unique('memberships_org_id_id_unique').on(table.orgId, table.id),
    unique('memberships_org_id_member_id_id_unique').on(table.orgId, table.memberId, table.id),
    foreignKey({
      name: 'memberships_member_same_org_fk',
      columns: [table.orgId, table.memberId],
      foreignColumns: [members.orgId, members.id],
    }),
    foreignKey({
      name: 'memberships_plan_same_org_fk',
      columns: [table.orgId, table.planId],
      foreignColumns: [plans.orgId, plans.id],
    }),
    index('memberships_org_id_member_id_idx').on(table.orgId, table.memberId),
    index('memberships_org_id_ends_on_idx').on(table.orgId, table.endsOn),
    check('memberships_ends_after_start', sql`${table.endsOn} >= ${table.startsOn}`),
    check(
      'memberships_visits_left_not_negative',
      sql`${table.visitsLeft} is null or ${table.visitsLeft} >= 0`,
    ),
  ],
);

export const membershipHistory = pgTable(
  'membership_history',
  {
    id: id(),
    orgId: uuid()
      .notNull()
      .references(() => organizations.id),
    membershipId: uuid().notNull(),
    change: membershipChangeEnum().notNull(),
    changedBy: uuid(),
    changedByDeviceId: uuid(),
    snapshot: jsonb().notNull(),
    changedAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: 'membership_history_membership_same_org_fk',
      columns: [table.orgId, table.membershipId],
      foreignColumns: [memberships.orgId, memberships.id],
    }),
    foreignKey({
      name: 'membership_history_changed_by_same_org_fk',
      columns: [table.orgId, table.changedBy],
      foreignColumns: [users.orgId, users.id],
    }),
    foreignKey({
      name: 'membership_history_changed_by_device_same_org_fk',
      columns: [table.orgId, table.changedByDeviceId],
      foreignColumns: [devices.orgId, devices.id],
    }),
    index('membership_history_org_id_membership_id_idx').on(table.orgId, table.membershipId),
  ],
);
