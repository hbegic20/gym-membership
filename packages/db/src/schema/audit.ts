import { foreignKey, index, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { users } from './auth';
import { createdAt, id } from './columns';
import { devices } from './devices';
import { organizations } from './organizations';

export const auditLog = pgTable(
  'audit_log',
  {
    id: id(),
    orgId: uuid()
      .notNull()
      .references(() => organizations.id),
    actorId: uuid(),
    actorDeviceId: uuid(),
    action: text().notNull(),
    entity: text().notNull(),
    entityId: uuid().notNull(),
    before: jsonb(),
    after: jsonb(),
    at: createdAt(),
  },
  (table) => [
    foreignKey({
      name: 'audit_log_actor_same_org_fk',
      columns: [table.orgId, table.actorId],
      foreignColumns: [users.orgId, users.id],
    }),
    foreignKey({
      name: 'audit_log_actor_device_same_org_fk',
      columns: [table.orgId, table.actorDeviceId],
      foreignColumns: [devices.orgId, devices.id],
    }),
    index('audit_log_org_id_entity_idx').on(table.orgId, table.entity, table.entityId),
    index('audit_log_org_id_at_idx').on(table.orgId, table.at),
  ],
);
