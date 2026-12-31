import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { checkins } from './checkins';
import { createdAt, id, instant } from './columns';
import { devices } from './devices';
import { checkinReasonEnum, offlineOutcomeEnum, offlineShownEnum } from './enums';
import { members } from './members';
import { organizations } from './organizations';

export const offlineScans = pgTable(
  'offline_scans',
  {
    id: id(),
    orgId: uuid()
      .notNull()
      .references(() => organizations.id),
    deviceId: uuid().notNull(),
    idempotencyKey: text().notNull(),
    scannedAt: instant().notNull(),
    scannedCodeHash: text().notNull(),
    memberId: uuid(),
    checkinId: uuid(),
    shown: offlineShownEnum().notNull(),
    outcome: offlineOutcomeEnum().notNull(),
    reason: checkinReasonEnum(),
    mismatch: boolean().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    unique('offline_scans_org_id_idempotency_key_unique').on(table.orgId, table.idempotencyKey),
    index('offline_scans_org_id_mismatch_scanned_at_idx')
      .on(table.orgId, table.scannedAt)
      .where(sql`${table.mismatch}`),
    foreignKey({
      name: 'offline_scans_device_same_org_fk',
      columns: [table.orgId, table.deviceId],
      foreignColumns: [devices.orgId, devices.id],
    }),
    foreignKey({
      name: 'offline_scans_member_same_org_fk',
      columns: [table.orgId, table.memberId],
      foreignColumns: [members.orgId, members.id],
    }),
    foreignKey({
      name: 'offline_scans_checkin_same_org_fk',
      columns: [table.orgId, table.checkinId],
      foreignColumns: [checkins.orgId, checkins.id],
    }),
    check(
      'offline_scans_mismatch_matches',
      sql`${table.mismatch} = ((${table.shown} in ('ok', 'warn')) <> (${table.outcome} in ('ok', 'warn')))`,
    ),
    check(
      'offline_scans_checkin_matches_outcome',
      sql`(${table.checkinId} is not null) = (${table.outcome} in ('ok', 'warn', 'denied'))`,
    ),
    check(
      'offline_scans_member_matches_outcome',
      sql`(${table.memberId} is null) = (${table.outcome} = 'unknown')`,
    ),
    check('offline_scans_code_hash_format', sql`${table.scannedCodeHash} ~ '^[0-9a-f]{64}$'`),
  ],
);
