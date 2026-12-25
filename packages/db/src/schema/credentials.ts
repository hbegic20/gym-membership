import { sql } from 'drizzle-orm';
import { check, foreignKey, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { users } from './auth';
import { id, instant, timestamps } from './columns';
import { credentialTypeEnum } from './enums';
import { members } from './members';
import { organizations } from './organizations';

export const credentials = pgTable(
  'credentials',
  {
    id: id(),
    orgId: uuid()
      .notNull()
      .references(() => organizations.id),
    memberId: uuid().notNull(),
    type: credentialTypeEnum().notNull(),
    code: text(),
    qrHandle: text(),
    qrSecret: text(),
    issuedBy: uuid(),
    blockedAt: instant(),
    blockedBy: uuid(),
    blockReason: text(),
    ...timestamps,
  },
  (table) => [
    unique('credentials_org_id_id_unique').on(table.orgId, table.id),
    unique('credentials_org_id_member_id_id_unique').on(table.orgId, table.memberId, table.id),
    unique('credentials_org_id_code_unique').on(table.orgId, table.code),
    unique('credentials_org_id_qr_handle_unique').on(table.orgId, table.qrHandle),
    uniqueIndex('credentials_one_active_per_type')
      .on(table.orgId, table.memberId, table.type)
      .where(sql`${table.blockedAt} is null`),
    foreignKey({
      name: 'credentials_member_same_org_fk',
      columns: [table.orgId, table.memberId],
      foreignColumns: [members.orgId, members.id],
    }),
    foreignKey({
      name: 'credentials_issued_by_same_org_fk',
      columns: [table.orgId, table.issuedBy],
      foreignColumns: [users.orgId, users.id],
    }),
    foreignKey({
      name: 'credentials_blocked_by_same_org_fk',
      columns: [table.orgId, table.blockedBy],
      foreignColumns: [users.orgId, users.id],
    }),
    check(
      'credentials_shape',
      sql`(${table.type} = 'qr' and ${table.code} is null and ${table.qrHandle} is not null and ${table.qrSecret} is not null)
        or (${table.type} <> 'qr' and ${table.code} is not null and ${table.qrHandle} is null and ${table.qrSecret} is null)`,
    ),
    check(
      'credentials_code_format',
      sql`${table.code} is null or ${table.code} ~ '^[0-9A-Z-]{4,32}$'`,
    ),
    check(
      'credentials_qr_handle_format',
      sql`${table.qrHandle} is null or ${table.qrHandle} ~ '^[0-9]{11}$'`,
    ),
    check(
      'credentials_qr_secret_format',
      sql`${table.qrSecret} is null
        or ${table.qrSecret} ~ '^v[0-9]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$'`,
    ),
    check(
      'credentials_blocked_together',
      sql`(${table.blockedAt} is null) = (${table.blockedBy} is null)`,
    ),
    check(
      'credentials_block_reason_shape',
      sql`${table.blockReason} is null
        or (${table.blockedAt} is not null and length(btrim(${table.blockReason})) between 3 and 500)`,
    ),
  ],
);
