import { sql } from 'drizzle-orm';
import { check, foreignKey, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { users } from './auth';
import { id, instant, timestamps } from './columns';
import { deviceKindEnum } from './enums';
import { organizations } from './organizations';

export const devices = pgTable(
  'devices',
  {
    id: id(),
    orgId: uuid()
      .notNull()
      .references(() => organizations.id),
    name: text().notNull(),
    kind: deviceKindEnum().notNull(),
    tokenHash: text().notNull(),
    createdBy: uuid().notNull(),
    lastSeenAt: instant(),
    revokedAt: instant(),
    revokedBy: uuid(),
    ...timestamps,
  },
  (table) => [
    unique('devices_org_id_id_unique').on(table.orgId, table.id),
    unique('devices_token_hash_unique').on(table.tokenHash),
    foreignKey({
      name: 'devices_created_by_same_org_fk',
      columns: [table.orgId, table.createdBy],
      foreignColumns: [users.orgId, users.id],
    }),
    foreignKey({
      name: 'devices_revoked_by_same_org_fk',
      columns: [table.orgId, table.revokedBy],
      foreignColumns: [users.orgId, users.id],
    }),
    check('devices_token_hash_is_sha256_hex', sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check('devices_name_length', sql`length(btrim(${table.name})) between 1 and 60`),
    check(
      'devices_revoked_together',
      sql`(${table.revokedAt} is null) = (${table.revokedBy} is null)`,
    ),
  ],
);
