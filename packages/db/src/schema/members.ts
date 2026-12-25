import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { id, instant, timestamps } from './columns';
import { memberStatusEnum } from './enums';
import { organizations } from './organizations';

export const members = pgTable(
  'members',
  {
    id: id(),
    orgId: uuid()
      .notNull()
      .references(() => organizations.id),
    memberNumber: integer().notNull(),
    userId: uuid(),
    name: text().notNull(),
    phone: text(),
    photoUrl: text(),
    status: memberStatusEnum().notNull().default('pending'),
    rulesVersion: integer(),
    rulesAcceptedAt: instant(),
    ...timestamps,
  },
  (table) => [
    unique('members_org_id_id_unique').on(table.orgId, table.id),
    unique('members_org_id_member_number_unique').on(table.orgId, table.memberNumber),
    unique('members_user_id_unique').on(table.userId),
    foreignKey({
      name: 'members_user_same_org_fk',
      columns: [table.orgId, table.userId],
      foreignColumns: [users.orgId, users.id],
    }),
    index('members_org_id_status_idx').on(table.orgId, table.status),
    index('members_org_id_name_idx').on(table.orgId, sql`lower(${table.name})`, table.id),
    check('members_member_number_positive', sql`${table.memberNumber} > 0`),
    check(
      'members_rules_accepted_together',
      sql`(${table.rulesVersion} is null) = (${table.rulesAcceptedAt} is null)`,
    ),
  ],
);
