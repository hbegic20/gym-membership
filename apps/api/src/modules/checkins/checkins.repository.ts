import {
  checkins,
  credentials,
  DEFAULT_ORGANIZATION_SETTINGS,
  devices,
  members,
  membershipHistory,
  offlineScans,
  memberships,
  organizations,
  plans,
  type Database,
  type Transaction,
} from '@gym/db';
import {
  REPEAT_WINDOW_SECONDS,
  type Checkin,
  type CheckinListItem,
  type CheckinListQuery,
  type CheckinMethod,
  type PlanType,
  type CheckinReason,
  type OfflineScan,
  type CheckinResult,
  type CredentialType,
  type EntryMembership,
  type Membership,
  type ScanCode,
} from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNull, lte, ne, sql, type SQL } from 'drizzle-orm';
import { RequestContext } from '../../context/request-context';
import { DATABASE } from '../../database/database.module';
import type { EntryMembershipFacts, MembershipMove } from './checkins.service';

export interface ScannedCredentialRow {
  id: string;
  memberId: string;
  type: CredentialType;
  blocked: boolean;
  qrSecret: string | null;
}

export interface ScanClock {
  now: Date;
  today: string;
  graceDays: number;
}

export interface NewCheckin {
  memberId: string;
  membershipId: string | null;
  credentialId: string | null;
  deviceId: string | null;
  staffId: string | null;
  method: CheckinMethod;
  result: CheckinResult;
  reason: CheckinReason | null;
  visitsLeftAfter: number | null;
  idempotencyKey: string;
  overrideOf?: string;
  overrideReason?: string;
  at?: Date;
  offline?: boolean;
}

export type OfflineScanRecord = OfflineScan & { scannedCodeHash: string };

export type NewOfflineScan = Omit<OfflineScanRecord, 'id' | 'deviceId' | 'scannedAt'> & {
  scannedAt: Date;
};

export interface OverridableCheckin {
  id: string;
  memberId: string;
  credentialId: string | null;
  deviceId: string | null;
  method: CheckinMethod;
  result: CheckinResult;
  day: string;
}

export type StoredCheckin = Checkin & { credentialId: string | null };

export type CheckinPageQuery = Omit<CheckinListQuery, 'cursor'> & { afterId?: string | undefined };

export interface CheckinPage {
  items: CheckinListItem[];
  nextAfterId: string | null;
}

export type HistoryChange = 'visit_used' | 'corrected';

export interface SnapshotCredential {
  memberId: string;
  type: CredentialType;
  code: string | null;
  qrHandle: string | null;
}

export interface SnapshotMember {
  id: string;
  memberNumber: number;
  name: string;
  photoUrl: string | null;
}

export interface SnapshotPack extends EntryMembershipFacts {
  memberId: string;
  planName: string;
  planType: PlanType;
}

export interface SnapshotRows {
  credentials: SnapshotCredential[];
  members: SnapshotMember[];
  packs: SnapshotPack[];
}

const checkinColumns = {
  id: checkins.id,
  memberId: checkins.memberId,
  deviceId: checkins.deviceId,
  staffId: checkins.staffId,
  method: checkins.method,
  result: checkins.result,
  reason: checkins.reason,
  visitsLeftAfter: checkins.visitsLeftAfter,
  overrideOf: checkins.overrideOf,
  offline: checkins.offline,
  at: checkins.at,
};

const membershipColumns = {
  id: memberships.id,
  memberId: memberships.memberId,
  planId: memberships.planId,
  startsOn: memberships.startsOn,
  endsOn: memberships.endsOn,
  visitsLeft: memberships.visitsLeft,
  frozenUntil: memberships.frozenUntil,
  cancelledAt: memberships.cancelledAt,
};

const offlineScanColumns = {
  id: offlineScans.id,
  deviceId: offlineScans.deviceId,
  idempotencyKey: offlineScans.idempotencyKey,
  scannedAt: offlineScans.scannedAt,
  scannedCodeHash: offlineScans.scannedCodeHash,
  memberId: offlineScans.memberId,
  checkinId: offlineScans.checkinId,
  shown: offlineScans.shown,
  outcome: offlineScans.outcome,
  reason: offlineScans.reason,
  mismatch: offlineScans.mismatch,
};

type OfflineScanRow = Omit<OfflineScanRecord, 'scannedAt'> & { scannedAt: Date };

function toOfflineScan(row: OfflineScanRow): OfflineScanRecord {
  return { ...row, scannedAt: row.scannedAt.toISOString() };
}

type CheckinRow = Omit<Checkin, 'at'> & { at: Date };
type MembershipRow = Omit<Membership, 'cancelledAt'> & { cancelledAt: Date | null };

function toCheckin(row: CheckinRow): Checkin {
  return { ...row, at: row.at.toISOString() };
}

function toMembership(row: MembershipRow): Membership {
  return { ...row, cancelledAt: row.cancelledAt?.toISOString() ?? null };
}

function single<Row>(rows: Row[], what: string): Row {
  const [row] = rows;
  if (!row) {
    throw new Error(`Writing ${what} returned no row.`);
  }
  return row;
}

@Injectable()
export class CheckinsRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async list(query: CheckinPageQuery): Promise<CheckinPage> {
    const rows = await this.db
      .select({ ...checkinColumns, memberName: members.name, memberNumber: members.memberNumber })
      .from(checkins)
      .innerJoin(members, and(eq(members.orgId, checkins.orgId), eq(members.id, checkins.memberId)))
      .where(
        and(
          eq(checkins.orgId, this.context.orgId),
          query.memberId ? eq(checkins.memberId, query.memberId) : undefined,
          query.result ? eq(checkins.result, query.result) : undefined,
          query.date ? this.onDay(query.date) : undefined,
          query.afterId ? this.after(query.afterId) : undefined,
        ),
      )
      .orderBy(desc(checkins.at), desc(checkins.id))
      .limit(query.limit + 1);
    const items = rows.slice(0, query.limit).map(({ memberName, memberNumber, ...row }) => ({
      ...toCheckin(row),
      member: { name: memberName, memberNumber },
    }));
    return {
      items,
      nextAfterId: rows.length > query.limit ? (items.at(-1)?.id ?? null) : null,
    };
  }

  async findCredential(
    tx: Transaction,
    scanned: Exclude<ScanCode, { kind: 'invalid' }>,
  ): Promise<ScannedCredentialRow | null> {
    const match =
      scanned.kind === 'qr'
        ? and(eq(credentials.type, 'qr'), eq(credentials.qrHandle, scanned.handle))
        : and(ne(credentials.type, 'qr'), eq(credentials.code, scanned.code));
    return this.credentialWhere(tx, match);
  }

  async credentialById(tx: Transaction, id: string): Promise<ScannedCredentialRow | null> {
    return this.credentialWhere(tx, eq(credentials.id, id));
  }

  async findByIdempotencyKey(tx: Transaction, key: string): Promise<StoredCheckin | null> {
    const [row] = await tx
      .select({ ...checkinColumns, credentialId: checkins.credentialId })
      .from(checkins)
      .where(and(eq(checkins.orgId, this.context.orgId), eq(checkins.idempotencyKey, key)))
      .limit(1);
    return row ? { ...toCheckin(row), credentialId: row.credentialId } : null;
  }

  async findCheckin(tx: Transaction, id: string): Promise<OverridableCheckin | null> {
    const [row] = await tx
      .select({
        id: checkins.id,
        memberId: checkins.memberId,
        credentialId: checkins.credentialId,
        deviceId: checkins.deviceId,
        method: checkins.method,
        result: checkins.result,
        day: sql<string>`(${checkins.at} at time zone ${organizations.timeZone})::date::text`,
      })
      .from(checkins)
      .innerJoin(organizations, eq(organizations.id, checkins.orgId))
      .where(and(eq(checkins.orgId, this.context.orgId), eq(checkins.id, id)))
      .limit(1);
    return row ?? null;
  }

  async findOverrideOf(tx: Transaction, id: string): Promise<Checkin | null> {
    const [row] = await tx
      .select(checkinColumns)
      .from(checkins)
      .where(and(eq(checkins.orgId, this.context.orgId), eq(checkins.overrideOf, id)))
      .limit(1);
    return row ? toCheckin(row) : null;
  }

  async snapshotRows(tx: Transaction): Promise<SnapshotRows> {
    const active = and(eq(credentials.orgId, this.context.orgId), isNull(credentials.blockedAt));
    const scannable = tx.select({ memberId: credentials.memberId }).from(credentials).where(active);
    const credentialRows = await tx
      .select({
        memberId: credentials.memberId,
        type: credentials.type,
        code: credentials.code,
        qrHandle: credentials.qrHandle,
      })
      .from(credentials)
      .where(active);
    const memberRows = await tx
      .select({
        id: members.id,
        memberNumber: members.memberNumber,
        name: members.name,
        photoUrl: members.photoUrl,
      })
      .from(members)
      .where(and(eq(members.orgId, this.context.orgId), inArray(members.id, scannable)));
    const packRows = await tx
      .select({
        id: memberships.id,
        memberId: memberships.memberId,
        startsOn: memberships.startsOn,
        endsOn: memberships.endsOn,
        visitsLeft: memberships.visitsLeft,
        frozenUntil: memberships.frozenUntil,
        cancelledAt: memberships.cancelledAt,
        createdAt: memberships.createdAt,
        planName: plans.name,
        planType: plans.type,
      })
      .from(memberships)
      .innerJoin(plans, and(eq(plans.orgId, memberships.orgId), eq(plans.id, memberships.planId)))
      .where(
        and(
          eq(memberships.orgId, this.context.orgId),
          isNull(memberships.cancelledAt),
          inArray(memberships.memberId, scannable),
        ),
      );
    return { credentials: credentialRows, members: memberRows, packs: packRows };
  }

  async dayOf(tx: Transaction, at: Date): Promise<string> {
    const [row] = await tx
      .select({
        day: sql<string>`(${at.toISOString()}::timestamptz at time zone ${organizations.timeZone})::date::text`,
      })
      .from(organizations)
      .where(eq(organizations.id, this.context.orgId));
    if (!row) {
      throw new Error('The gym of the request context does not exist.');
    }
    return row.day;
  }

  async findOfflineScan(tx: Transaction, key: string): Promise<OfflineScanRecord | null> {
    const [row] = await tx
      .select(offlineScanColumns)
      .from(offlineScans)
      .where(and(eq(offlineScans.orgId, this.context.orgId), eq(offlineScans.idempotencyKey, key)))
      .limit(1);
    return row ? toOfflineScan(row) : null;
  }

  async insertOfflineScan(tx: Transaction, values: NewOfflineScan): Promise<OfflineScanRecord> {
    const rows = await tx
      .insert(offlineScans)
      .values({ ...values, orgId: this.context.orgId, deviceId: this.requiredDeviceId() })
      .returning(offlineScanColumns);
    return toOfflineScan(single(rows, 'an offline scan'));
  }

  async devicePairedAt(tx: Transaction): Promise<Date> {
    const [row] = await tx
      .select({ createdAt: devices.createdAt })
      .from(devices)
      .where(and(eq(devices.orgId, this.context.orgId), eq(devices.id, this.requiredDeviceId())));
    if (!row) {
      throw new Error('The device of the request context does not exist.');
    }
    return row.createdAt;
  }

  async clock(tx: Transaction): Promise<ScanClock> {
    const [row] = await tx
      .select({
        now: sql<Date>`now()`.mapWith(checkins.at),
        today: sql<string>`(now() at time zone ${organizations.timeZone})::date::text`,
        graceDays: sql<number>`coalesce(
          (${organizations.settings} ->> 'graceDays')::int,
          ${DEFAULT_ORGANIZATION_SETTINGS.graceDays}
        )`.mapWith(Number),
      })
      .from(organizations)
      .where(eq(organizations.id, this.context.orgId));
    if (!row) {
      throw new Error('The gym of the request context does not exist.');
    }
    return row;
  }

  async nearestAdmitted(tx: Transaction, memberId: string, at: Date): Promise<Checkin | null> {
    const window = sql`make_interval(secs => ${REPEAT_WINDOW_SECONDS})`;
    const [row] = await tx
      .select(checkinColumns)
      .from(checkins)
      .where(
        and(
          eq(checkins.orgId, this.context.orgId),
          eq(checkins.memberId, memberId),
          inArray(checkins.result, ['ok', 'warn']),
          sql`${checkins.at} > ${at}::timestamptz - ${window}`,
          sql`${checkins.at} < ${at}::timestamptz + ${window}`,
        ),
      )
      .orderBy(sql`abs(extract(epoch from ${checkins.at} - ${at}::timestamptz))`, desc(checkins.id))
      .limit(1);
    return row ? toCheckin(row) : null;
  }

  async memberships(tx: Transaction, memberId: string): Promise<EntryMembershipFacts[]> {
    return tx
      .select({
        id: memberships.id,
        startsOn: memberships.startsOn,
        endsOn: memberships.endsOn,
        visitsLeft: memberships.visitsLeft,
        frozenUntil: memberships.frozenUntil,
        cancelledAt: memberships.cancelledAt,
        createdAt: memberships.createdAt,
      })
      .from(memberships)
      .where(this.ofMember(memberId));
  }

  async findMembership(tx: Transaction, id: string): Promise<Membership | null> {
    const [row] = await tx
      .select(membershipColumns)
      .from(memberships)
      .where(this.membershipById(id))
      .limit(1);
    return row ? toMembership(row) : null;
  }

  async movePack(tx: Transaction, move: MembershipMove): Promise<Membership> {
    const rows = await tx
      .update(memberships)
      .set({ startsOn: move.startsOn, endsOn: move.endsOn })
      .where(and(this.membershipById(move.membershipId), isNull(memberships.cancelledAt)))
      .returning(membershipColumns);
    return toMembership(single(rows, 'a moved membership'));
  }

  async useVisit(tx: Transaction, id: string): Promise<Membership> {
    const rows = await tx
      .update(memberships)
      .set({ visitsLeft: sql`${memberships.visitsLeft} - 1` })
      .where(and(this.membershipById(id), gt(memberships.visitsLeft, 0)))
      .returning(membershipColumns);
    return toMembership(single(rows, 'a used visit'));
  }

  async recordHistory(
    tx: Transaction,
    membership: Membership,
    change: HistoryChange,
  ): Promise<void> {
    const { planId, startsOn, endsOn, visitsLeft, frozenUntil, cancelledAt } = membership;
    await tx.insert(membershipHistory).values({
      orgId: this.context.orgId,
      membershipId: membership.id,
      change,
      changedBy: this.context.userId ?? null,
      changedByDeviceId: this.context.deviceId ?? null,
      snapshot: { planId, startsOn, endsOn, visitsLeft, frozenUntil, cancelledAt },
    });
  }

  async insertCheckin(tx: Transaction, values: NewCheckin): Promise<Checkin> {
    const rows = await tx
      .insert(checkins)
      .values({
        ...values,
        reason: this.storedReason(values.reason),
        orgId: this.context.orgId,
      })
      .returning(checkinColumns);
    return toCheckin(single(rows, 'a check-in'));
  }

  async entryMembership(
    tx: Transaction,
    memberId: string,
    today: string,
    usedMembershipId: string | null,
  ): Promise<EntryMembership | null> {
    const [row] = await tx
      .select({
        planName: plans.name,
        planType: plans.type,
        endsOn: memberships.endsOn,
        visitsLeft: memberships.visitsLeft,
      })
      .from(memberships)
      .innerJoin(plans, and(eq(plans.orgId, memberships.orgId), eq(plans.id, memberships.planId)))
      .where(
        and(
          this.ofMember(memberId),
          isNull(memberships.cancelledAt),
          usedMembershipId
            ? eq(memberships.id, usedMembershipId)
            : lte(memberships.startsOn, today),
        ),
      )
      .orderBy(desc(memberships.startsOn), desc(memberships.id))
      .limit(1);
    return row ?? null;
  }

  private async credentialWhere(
    tx: Transaction,
    match: SQL | undefined,
  ): Promise<ScannedCredentialRow | null> {
    const [row] = await tx
      .select({
        id: credentials.id,
        memberId: credentials.memberId,
        type: credentials.type,
        blocked: sql<boolean>`${credentials.blockedAt} is not null`,
        qrSecret: credentials.qrSecret,
      })
      .from(credentials)
      .where(and(eq(credentials.orgId, this.context.orgId), match))
      .limit(1);
    return row ?? null;
  }

  private storedReason(reason: CheckinReason | null): CheckinReason {
    if (!reason) {
      throw new Error('A stored check-in needs a reason.');
    }
    return reason;
  }

  private onDay(date: string): SQL {
    const timeZone = sql`(select ${organizations.timeZone} from ${organizations} where ${organizations.id} = ${this.context.orgId})`;
    const dayStart = (day: SQL) => sql`(${day})::timestamp at time zone ${timeZone}`;
    return sql`${checkins.at} >= ${dayStart(sql`${date}::date`)}
      and ${checkins.at} < ${dayStart(sql`${date}::date + 1`)}`;
  }

  private after(id: string): SQL {
    return sql`(${checkins.at}, ${checkins.id}) < (
      select previous.at, previous.id from ${checkins} as previous
      where previous.org_id = ${this.context.orgId} and previous.id = ${id}::uuid
    )`;
  }

  private requiredDeviceId(): string {
    const deviceId = this.context.deviceId;
    if (!deviceId) {
      throw new Error('An offline scan needs a paired device in the request context.');
    }
    return deviceId;
  }

  private ofMember(memberId: string): SQL | undefined {
    return and(eq(memberships.orgId, this.context.orgId), eq(memberships.memberId, memberId));
  }

  private membershipById(id: string): SQL | undefined {
    return and(eq(memberships.orgId, this.context.orgId), eq(memberships.id, id));
  }
}
