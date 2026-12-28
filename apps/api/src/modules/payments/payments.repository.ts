import {
  DEFAULT_ORGANIZATION_SETTINGS,
  membershipHistory,
  memberships,
  organizations,
  payments,
  plans,
  shifts,
  type Database,
  type Transaction,
} from '@gym/db';
import type {
  Membership,
  Payment,
  PaymentListItem,
  PaymentListQuery,
  PaymentMethod,
  PlanType,
} from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { RequestContext } from '../../context/request-context';
import { DATABASE } from '../../database/database.module';
import type { EntryMembershipFacts } from '../checkins/checkins.service';

export interface SalePlan {
  id: string;
  priceFeninga: number;
  type: PlanType;
  length: number;
  validDays: number | null;
  archivedAt: string | null;
}

export type StoredPayment = Payment & { takenOn: string };

export interface NewMembership {
  memberId: string;
  planId: string;
  startsOn: string;
  endsOn: string;
  visitsLeft: number | null;
}

export interface NewPayment {
  memberId: string;
  membershipId: string;
  amountFeninga: number;
  method: PaymentMethod;
  idempotencyKey: string;
  stornoOf?: string;
  stornoReason?: string;
}

export type MembershipChange = 'created' | 'renewed' | 'cancelled';

export interface GymClock {
  now: Date;
  today: string;
  graceDays: number;
}

export type PaymentPageQuery = Omit<PaymentListQuery, 'cursor'> & {
  afterId: string | undefined;
};

export interface PaymentPage {
  items: PaymentListItem[];
  nextAfterId: string | null;
}

const paymentColumns = {
  id: payments.id,
  memberId: payments.memberId,
  membershipId: payments.membershipId,
  amountFeninga: payments.amountFeninga,
  method: payments.method,
  takenBy: payments.takenBy,
  shiftId: payments.shiftId,
  stornoOf: payments.stornoOf,
  stornoReason: payments.stornoReason,
  createdAt: payments.createdAt,
  takenOn: sql<string>`(payments.created_at at time zone (
    select gym.time_zone from organizations as gym where gym.id = payments.org_id
  ))::date::text`,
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

type PaymentRow = Omit<StoredPayment, 'createdAt'> & { createdAt: Date };
type MembershipRow = Omit<Membership, 'cancelledAt'> & { cancelledAt: Date | null };

function toPayment(row: PaymentRow): StoredPayment {
  return { ...row, createdAt: row.createdAt.toISOString() };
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
export class PaymentsRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async list(query: PaymentPageQuery): Promise<PaymentPage> {
    const rows = await this.db
      .select({ ...paymentColumns, planName: plans.name })
      .from(payments)
      .leftJoin(
        memberships,
        and(eq(memberships.orgId, payments.orgId), eq(memberships.id, payments.membershipId)),
      )
      .leftJoin(plans, and(eq(plans.orgId, memberships.orgId), eq(plans.id, memberships.planId)))
      .where(
        and(
          eq(payments.orgId, this.context.orgId),
          query.memberId ? eq(payments.memberId, query.memberId) : undefined,
          query.date ? this.onDay(query.date) : undefined,
          query.afterId ? this.after(query.afterId) : undefined,
        ),
      )
      .orderBy(desc(payments.createdAt), desc(payments.id))
      .limit(query.limit + 1);
    const items = rows.slice(0, query.limit).map(({ planName, ...row }) => {
      const { takenOn: _takenOn, ...payment } = toPayment(row);
      return { ...payment, planName };
    });
    return {
      items,
      nextAfterId: rows.length > query.limit ? (items.at(-1)?.id ?? null) : null,
    };
  }

  async clock(tx: Transaction): Promise<GymClock> {
    const [row] = await tx
      .select({
        now: sql<Date>`now()`.mapWith(memberships.createdAt),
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

  async find(tx: Transaction, id: string): Promise<StoredPayment | null> {
    return this.findWhere(tx, eq(payments.id, id));
  }

  async findByIdempotencyKey(tx: Transaction, key: string): Promise<StoredPayment | null> {
    return this.findWhere(tx, eq(payments.idempotencyKey, key));
  }

  async findStornoOf(tx: Transaction, id: string): Promise<StoredPayment | null> {
    return this.findWhere(tx, eq(payments.stornoOf, id));
  }

  async planForSale(tx: Transaction, id: string): Promise<SalePlan | null> {
    const [row] = await tx
      .select({
        id: plans.id,
        priceFeninga: plans.priceFeninga,
        type: plans.type,
        length: plans.length,
        validDays: plans.validDays,
        archivedAt: plans.archivedAt,
      })
      .from(plans)
      .where(and(eq(plans.orgId, this.context.orgId), eq(plans.id, id)))
      .limit(1);
    return row ? { ...row, archivedAt: row.archivedAt?.toISOString() ?? null } : null;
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
      .where(and(eq(memberships.orgId, this.context.orgId), eq(memberships.memberId, memberId)));
  }

  async latestMembership(tx: Transaction, memberId: string): Promise<Membership | null> {
    const [row] = await tx
      .select(membershipColumns)
      .from(memberships)
      .where(
        and(
          eq(memberships.orgId, this.context.orgId),
          eq(memberships.memberId, memberId),
          isNull(memberships.cancelledAt),
        ),
      )
      .orderBy(desc(memberships.id))
      .limit(1);
    return row ? toMembership(row) : null;
  }

  async findMembership(tx: Transaction, id: string): Promise<Membership | null> {
    const [row] = await tx
      .select(membershipColumns)
      .from(memberships)
      .where(and(eq(memberships.orgId, this.context.orgId), eq(memberships.id, id)))
      .limit(1);
    return row ? toMembership(row) : null;
  }

  async insertMembership(tx: Transaction, values: NewMembership): Promise<Membership> {
    const rows = await tx
      .insert(memberships)
      .values({ ...values, orgId: this.context.orgId })
      .returning(membershipColumns);
    return toMembership(single(rows, 'a membership'));
  }

  async cancelMembership(tx: Transaction, id: string): Promise<Membership> {
    const rows = await tx
      .update(memberships)
      .set({ cancelledAt: sql`now()` })
      .where(and(eq(memberships.orgId, this.context.orgId), eq(memberships.id, id)))
      .returning(membershipColumns);
    return toMembership(single(rows, 'a cancelled membership'));
  }

  async recordHistory(
    tx: Transaction,
    membership: Membership,
    change: MembershipChange,
  ): Promise<void> {
    const { planId, startsOn, endsOn, visitsLeft, frozenUntil, cancelledAt } = membership;
    await tx.insert(membershipHistory).values({
      orgId: this.context.orgId,
      membershipId: membership.id,
      change,
      changedBy: this.staffId(),
      snapshot: { planId, startsOn, endsOn, visitsLeft, frozenUntil, cancelledAt },
    });
  }

  async insertPayment(tx: Transaction, values: NewPayment): Promise<StoredPayment> {
    const staffId = this.staffId();
    const openShift = sql`(
      select ${shifts.id} from ${shifts}
      where ${shifts.orgId} = ${this.context.orgId}
        and ${shifts.staffId} = ${staffId}
        and ${shifts.closedAt} is null
    )`;
    const rows = await tx
      .insert(payments)
      .values({ ...values, orgId: this.context.orgId, takenBy: staffId, shiftId: openShift })
      .returning(paymentColumns);
    return toPayment(single(rows, 'a payment'));
  }

  private async findWhere(tx: Transaction, condition: SQL): Promise<StoredPayment | null> {
    const [row] = await tx
      .select(paymentColumns)
      .from(payments)
      .where(and(eq(payments.orgId, this.context.orgId), condition))
      .limit(1);
    return row ? toPayment(row) : null;
  }

  private onDay(date: string): SQL {
    const timeZone = sql`(select ${organizations.timeZone} from ${organizations} where ${organizations.id} = ${this.context.orgId})`;
    const dayStart = (day: SQL) => sql`(${day})::timestamp at time zone ${timeZone}`;
    return sql`${payments.createdAt} >= ${dayStart(sql`${date}::date`)}
      and ${payments.createdAt} < ${dayStart(sql`${date}::date + 1`)}`;
  }

  private after(id: string): SQL {
    return sql`(${payments.createdAt}, ${payments.id}) < (
      select previous.created_at, previous.id from ${payments} as previous
      where previous.org_id = ${this.context.orgId} and previous.id = ${id}::uuid
    )`;
  }

  private staffId(): string {
    const staffId = this.context.userId;
    if (!staffId) {
      throw new Error('Taking a payment needs a signed-in staff member in the request context.');
    }
    return staffId;
  }
}
