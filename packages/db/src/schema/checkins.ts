import { sql } from 'drizzle-orm';
import {
  boolean,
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
import { createdAt, id, instant } from './columns';
import { credentials } from './credentials';
import { devices } from './devices';
import { checkinMethodEnum, checkinReasonEnum, checkinResultEnum } from './enums';
import { members } from './members';
import { memberships } from './memberships';
import { organizations } from './organizations';

export const checkins = pgTable(
  'checkins',
  {
    id: id(),
    orgId: uuid()
      .notNull()
      .references(() => organizations.id),
    memberId: uuid().notNull(),
    membershipId: uuid(),
    credentialId: uuid(),
    deviceId: uuid(),
    staffId: uuid(),
    method: checkinMethodEnum().notNull(),
    result: checkinResultEnum().notNull(),
    reason: checkinReasonEnum().notNull(),
    visitsLeftAfter: integer(),
    overrideOf: uuid(),
    overrideReason: text(),
    offline: boolean().notNull().default(false),
    idempotencyKey: text().notNull(),
    at: instant().notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    unique('checkins_org_id_id_unique').on(table.orgId, table.id),
    unique('checkins_org_id_idempotency_key_unique').on(table.orgId, table.idempotencyKey),
    unique('checkins_one_override_per_checkin').on(table.overrideOf),
    foreignKey({
      name: 'checkins_member_same_org_fk',
      columns: [table.orgId, table.memberId],
      foreignColumns: [members.orgId, members.id],
    }),
    foreignKey({
      name: 'checkins_membership_same_member_fk',
      columns: [table.orgId, table.memberId, table.membershipId],
      foreignColumns: [memberships.orgId, memberships.memberId, memberships.id],
    }),
    foreignKey({
      name: 'checkins_credential_same_member_fk',
      columns: [table.orgId, table.memberId, table.credentialId],
      foreignColumns: [credentials.orgId, credentials.memberId, credentials.id],
    }),
    foreignKey({
      name: 'checkins_device_same_org_fk',
      columns: [table.orgId, table.deviceId],
      foreignColumns: [devices.orgId, devices.id],
    }),
    foreignKey({
      name: 'checkins_staff_same_org_fk',
      columns: [table.orgId, table.staffId],
      foreignColumns: [users.orgId, users.id],
    }),
    foreignKey({
      name: 'checkins_override_same_org_fk',
      columns: [table.orgId, table.overrideOf],
      foreignColumns: [table.orgId, table.id],
    }),
    index('checkins_org_id_member_id_at_idx').on(table.orgId, table.memberId, table.at),
    index('checkins_org_id_at_idx').on(table.orgId, table.at),
    check(
      'checkins_credential_matches_method',
      sql`(${table.credentialId} is not null) = (${table.method} in ('qr', 'card', 'tag'))`,
    ),
    check(
      'checkins_manual_has_staff',
      sql`${table.method} <> 'manual' or ${table.staffId} is not null`,
    ),
    check(
      'checkins_scan_has_actor',
      sql`${table.method} not in ('qr', 'card', 'tag')
        or ${table.deviceId} is not null or ${table.staffId} is not null`,
    ),
    check(
      'checkins_screen_has_device',
      sql`${table.method} <> 'screen' or ${table.deviceId} is not null`,
    ),
    check(
      'checkins_override_shape',
      sql`(${table.overrideOf} is null and ${table.overrideReason} is null
          and ${table.reason} is distinct from 'staff_override')
        or (${table.overrideOf} is not null and ${table.staffId} is not null
          and ${table.reason} = 'staff_override' and ${table.result} <> 'denied'
          and ${table.overrideReason} is not null
          and length(btrim(${table.overrideReason})) between 3 and 500)`,
    ),
    check(
      'checkins_reason_matches_result',
      sql`case ${table.reason}
        when 'active' then ${table.result} = 'ok'
        when 'expiring_soon' then ${table.result} = 'warn'
        when 'in_grace_period' then ${table.result} = 'warn'
        when 'few_visits_left' then ${table.result} = 'warn'
        when 'staff_override' then ${table.result} in ('ok', 'warn')
        else ${table.result} = 'denied'
      end`,
    ),
    check(
      'checkins_not_in_the_future',
      sql`${table.at} <= ${table.createdAt} + interval '5 minutes'`,
    ),
    check(
      'checkins_override_not_self',
      sql`${table.overrideOf} is null or ${table.overrideOf} <> ${table.id}`,
    ),
    check(
      'checkins_visits_left_shape',
      sql`${table.visitsLeftAfter} is null
        or (${table.visitsLeftAfter} >= 0 and ${table.result} <> 'denied')`,
    ),
    check(
      'checkins_idempotency_key_length',
      sql`length(${table.idempotencyKey}) between 8 and 128`,
    ),
  ],
);
