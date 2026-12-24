import { addDays, isCalendarDate, LOCALES } from '@gym/shared';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../client';
import {
  members,
  membershipHistory,
  memberships,
  organizations,
  payments,
  plans,
  shifts,
  users,
} from '../schema';
import { newId } from '../schema/columns';
import { between, personName, seededRandom, type Random } from './random';

type MemberStatus = NonNullable<(typeof members.$inferInsert)['status']>;
type PaymentMethod = (typeof payments.$inferInsert)['method'];

export const MEMBER_STATUSES: readonly MemberStatus[] = [
  'pending',
  'active',
  'expiring',
  'unpaid',
  'frozen',
];

const PLANS = {
  monthly: { name: 'Monthly', priceFeninga: 5000, type: 'days', length: 30, validDays: 30 },
  student: { name: 'Student monthly', priceFeninga: 3500, type: 'days', length: 30, validDays: 30 },
  visits: { name: '12 visits', priceFeninga: 4000, type: 'visits', length: 12, validDays: 60 },
} as const;

type PlanKey = keyof typeof PLANS;

interface MembershipScenario {
  plan: PlanKey;
  endsInDays: number;
  visitsLeft?: number;
  frozenForDays?: number;
}

interface MemberScenario {
  status: MemberStatus;
  hasLogin: boolean;
  membership?: MembershipScenario;
}

export interface SeedOptions {
  today: string;
  slug?: string;
  randomSeed?: number;
}

export interface SeedSummary {
  skipped: boolean;
  slug: string;
  members: number;
  byStatus: Record<MemberStatus, number>;
  payments: number;
  staffLogins: string[];
}

const CLOSED_SHIFT_SHORTFALL_FENINGA = 200;

export function memberScenarios(random: Random): MemberScenario[] {
  const active: MemberScenario[] = Array.from({ length: 25 }, (_, index) => {
    const endsInDays = index === 0 ? 29 : index <= 2 ? 28 : 8 + ((index * 5) % 20);
    const plan: PlanKey = index % 5 === 4 ? 'visits' : index % 3 === 0 ? 'student' : 'monthly';
    return {
      status: 'active',
      hasLogin: index < 5,
      membership: {
        plan,
        endsInDays,
        ...(plan === 'visits' ? { visitsLeft: between(random, 2, 10) } : {}),
      },
    };
  });
  const expiring: MemberScenario[] = [0, 2, 4, 6, -1, -2, -3, -1].map((endsInDays) => ({
    status: 'expiring',
    hasLogin: false,
    membership: { plan: 'monthly', endsInDays },
  }));
  const unpaid: MemberScenario[] = Array.from({ length: 7 }, (_, index) => ({
    status: 'unpaid',
    hasLogin: false,
    membership: { plan: index % 2 === 0 ? 'monthly' : 'student', endsInDays: -(10 + index * 8) },
  }));
  const frozen: MemberScenario[] = Array.from({ length: 4 }, (_, index) => ({
    status: 'frozen',
    hasLogin: false,
    membership: { plan: 'monthly', endsInDays: 10 + index * 5, frozenForDays: 5 + index * 3 },
  }));
  const pending: MemberScenario[] = Array.from({ length: 6 }, () => ({
    status: 'pending',
    hasLogin: true,
  }));
  return [...active, ...expiring, ...unpaid, ...frozen, ...pending];
}

export async function seedDemoGym(db: Database, options: SeedOptions): Promise<SeedSummary> {
  const { today, slug = 'demo-gym', randomSeed = 42 } = options;
  if (!isCalendarDate(today)) {
    throw new RangeError(`today must be a calendar date like 2026-12-24, got ${today}`);
  }
  const random = seededRandom(randomSeed);
  const scenarios = memberScenarios(random);
  const byStatus = Object.fromEntries(
    MEMBER_STATUSES.map((status) => [status, scenarios.filter((s) => s.status === status).length]),
  ) as Record<MemberStatus, number>;
  const ownerEmail = `owner@${slug}.test`;
  const receptionEmail = `reception@${slug}.test`;
  const staffLogins = [ownerEmail, receptionEmail];

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, slug));
    if (existing) {
      return { skipped: true, slug, members: 0, byStatus, payments: 0, staffLogins };
    }

    const orgId = newId();
    await tx.insert(organizations).values({ id: orgId, slug, name: 'Demo Gym' });

    const ownerId = newId();
    const receptionId = newId();
    await tx.insert(users).values([
      {
        id: ownerId,
        orgId,
        name: 'Demo Owner',
        email: ownerEmail,
        role: 'owner',
        locale: 'bs',
      },
      {
        id: receptionId,
        orgId,
        name: 'Demo Reception',
        email: receptionEmail,
        role: 'reception',
        locale: 'en',
      },
    ]);

    const planIds = Object.fromEntries(
      (Object.keys(PLANS) as PlanKey[]).map((key) => [key, newId()]),
    ) as Record<PlanKey, string>;
    await tx.insert(plans).values(
      (Object.keys(PLANS) as PlanKey[]).map((key) => {
        const { validDays: _validDays, ...plan } = PLANS[key];
        return { id: planIds[key], orgId, ...plan };
      }),
    );

    const yesterday = addDays(today, -1);
    const openShiftId = newId();
    const closedShiftId = newId();

    const [counter] = await tx
      .update(organizations)
      .set({ nextMemberNumber: sql`${organizations.nextMemberNumber} + ${scenarios.length}` })
      .where(eq(organizations.id, orgId))
      .returning({ next: organizations.nextMemberNumber });
    const firstMemberNumber = (counter?.next ?? scenarios.length + 1) - scenarios.length;

    const memberRows: (typeof members.$inferInsert)[] = [];
    const loginRows: (typeof users.$inferInsert)[] = [];
    const membershipRows: (typeof memberships.$inferInsert)[] = [];
    const historyRows: (typeof membershipHistory.$inferInsert)[] = [];
    const paymentRows: (typeof payments.$inferInsert)[] = [];
    let loginCount = 0;

    scenarios.forEach((scenario, index) => {
      const memberId = newId();
      const name = personName(random);
      const joinedOn = scenario.membership
        ? membershipStart(today, scenario.membership)
        : addDays(today, -between(random, 0, 20));
      const joinedAt = atUtc(joinedOn, '09:00');

      let userId: string | null = null;
      if (scenario.hasLogin) {
        loginCount += 1;
        userId = newId();
        loginRows.push({
          id: userId,
          orgId,
          name,
          email: `member${String(loginCount).padStart(2, '0')}@${slug}.test`,
          role: 'member',
          locale: LOCALES[loginCount % LOCALES.length] ?? 'bs',
          createdAt: joinedAt,
        });
      }

      memberRows.push({
        id: memberId,
        orgId,
        memberNumber: firstMemberNumber + index,
        userId,
        name,
        status: scenario.status,
        rulesVersion: 1,
        rulesAcceptedAt: joinedAt,
        createdAt: joinedAt,
      });

      if (!scenario.membership) {
        return;
      }
      const membershipId = newId();
      const startsOn = membershipStart(today, scenario.membership);
      const endsOn = addDays(today, scenario.membership.endsInDays);
      const frozenUntil = scenario.membership.frozenForDays
        ? addDays(today, scenario.membership.frozenForDays)
        : null;
      const visitsLeft = scenario.membership.visitsLeft ?? null;
      const planId = planIds[scenario.membership.plan];
      membershipRows.push({
        id: membershipId,
        orgId,
        memberId,
        planId,
        startsOn,
        endsOn,
        visitsLeft,
        frozenUntil,
      });

      const paidAt = startsOn === today ? atUtc(today, '08:15') : atUtc(startsOn, '09:30');
      historyRows.push({
        orgId,
        membershipId,
        change: 'created',
        changedBy: receptionId,
        snapshot: { planId, startsOn, endsOn, visitsLeft, frozenUntil: null },
        changedAt: paidAt,
      });
      if (frozenUntil) {
        historyRows.push({
          orgId,
          membershipId,
          change: 'frozen',
          changedBy: receptionId,
          snapshot: { planId, startsOn, endsOn, visitsLeft, frozenUntil },
          changedAt: atUtc(today, '07:30'),
        });
      }

      const method: PaymentMethod = index % 3 === 0 ? 'card' : 'cash';
      paymentRows.push({
        orgId,
        memberId,
        membershipId,
        amountFeninga: PLANS[scenario.membership.plan].priceFeninga,
        method,
        takenBy: receptionId,
        shiftId: startsOn === today ? openShiftId : startsOn === yesterday ? closedShiftId : null,
        idempotencyKey: `seed-${slug}-payment-${String(index).padStart(3, '0')}`,
        createdAt: paidAt,
      });
    });

    const closedShiftCash = paymentRows
      .filter((payment) => payment.shiftId === closedShiftId && payment.method === 'cash')
      .reduce((sum, payment) => sum + payment.amountFeninga, 0);
    await tx.insert(shifts).values([
      {
        id: closedShiftId,
        orgId,
        staffId: receptionId,
        openedAt: atUtc(yesterday, '07:00'),
        closedAt: atUtc(yesterday, '19:00'),
        cashExpectedFeninga: closedShiftCash,
        cashCountedFeninga: Math.max(closedShiftCash - CLOSED_SHIFT_SHORTFALL_FENINGA, 0),
        note: 'Counted 2 KM less than expected.',
      },
      { id: openShiftId, orgId, staffId: receptionId, openedAt: atUtc(today, '07:00') },
    ]);

    await tx.insert(users).values(loginRows);
    await tx.insert(members).values(memberRows);
    await tx.insert(memberships).values(membershipRows);
    await tx.insert(membershipHistory).values(historyRows);
    await tx.insert(payments).values(paymentRows);

    const paidToday = paymentRows.find((payment) => payment.shiftId === openShiftId);
    if (paidToday) {
      const duplicateId = newId();
      await tx.insert(payments).values({
        ...paidToday,
        id: duplicateId,
        idempotencyKey: `seed-${slug}-payment-duplicate`,
        createdAt: atUtc(today, '08:16'),
      });
      await tx.insert(payments).values({
        ...paidToday,
        id: newId(),
        amountFeninga: -paidToday.amountFeninga,
        stornoOf: duplicateId,
        stornoReason: 'Duplicate entry',
        idempotencyKey: `seed-${slug}-payment-storno`,
        createdAt: atUtc(today, '08:20'),
      });
    }

    return {
      skipped: false,
      slug,
      members: memberRows.length,
      byStatus,
      payments: paymentRows.length + (paidToday ? 2 : 0),
      staffLogins,
    };
  });
}

function membershipStart(today: string, membership: MembershipScenario): string {
  return addDays(addDays(today, membership.endsInDays), -(PLANS[membership.plan].validDays - 1));
}

function atUtc(calendarDate: string, time: string): Date {
  return new Date(`${calendarDate}T${time}:00Z`);
}
