import type { Database } from '../../src/client';
import {
  auditLog,
  members,
  membershipHistory,
  memberships,
  organizations,
  payments,
  plans,
  shifts,
  users,
} from '../../src/schema';

let sequence = 0;
const nextSuffix = () => `${Date.now().toString(36)}${(sequence++).toString(36)}`;

function only<T>(rows: T[]): T {
  const [row] = rows;
  if (!row) {
    throw new Error('Insert returned no row');
  }
  return row;
}

type Insert<T extends { $inferInsert: unknown }> = Partial<T['$inferInsert']>;

export function createFactories(db: Database) {
  const factories = {
    organization: async (overrides: Insert<typeof organizations> = {}) =>
      only(
        await db
          .insert(organizations)
          .values({ slug: `gym-${nextSuffix()}`, name: 'Test Gym', ...overrides })
          .returning(),
      ),

    user: async (orgId: string, overrides: Insert<typeof users> = {}) =>
      only(
        await db
          .insert(users)
          .values({
            orgId,
            name: 'Test Staff',
            email: `staff-${nextSuffix()}@example.com`,
            role: 'reception',
            ...overrides,
          })
          .returning(),
      ),

    member: async (orgId: string, overrides: Insert<typeof members> = {}) =>
      only(
        await db
          .insert(members)
          .values({ orgId, memberNumber: ++sequence, name: 'Test Member', ...overrides })
          .returning(),
      ),

    plan: async (orgId: string, overrides: Insert<typeof plans> = {}) =>
      only(
        await db
          .insert(plans)
          .values({
            orgId,
            name: 'Mjesečna',
            priceFeninga: 5000,
            type: 'days',
            length: 30,
            ...overrides,
          })
          .returning(),
      ),

    membership: async (
      orgId: string,
      memberId: string,
      planId: string,
      overrides: Insert<typeof memberships> = {},
    ) =>
      only(
        await db
          .insert(memberships)
          .values({
            orgId,
            memberId,
            planId,
            startsOn: '2026-12-01',
            endsOn: '2026-12-31',
            ...overrides,
          })
          .returning(),
      ),

    shift: async (orgId: string, staffId: string, overrides: Insert<typeof shifts> = {}) =>
      only(
        await db
          .insert(shifts)
          .values({ orgId, staffId, ...overrides })
          .returning(),
      ),

    payment: async (
      orgId: string,
      memberId: string,
      takenBy: string,
      overrides: Insert<typeof payments> = {},
    ) =>
      only(
        await db
          .insert(payments)
          .values({
            orgId,
            memberId,
            takenBy,
            amountFeninga: 5000,
            method: 'cash',
            idempotencyKey: `key-${nextSuffix()}`,
            ...overrides,
          })
          .returning(),
      ),

    auditEntry: async (orgId: string, entityId: string) =>
      only(
        await db
          .insert(auditLog)
          .values({ orgId, action: 'payment.created', entity: 'payment', entityId })
          .returning(),
      ),

    historyEntry: async (orgId: string, membershipId: string) =>
      only(
        await db
          .insert(membershipHistory)
          .values({ orgId, membershipId, change: 'created', snapshot: {} })
          .returning(),
      ),

    gym: async () => {
      const organization = await factories.organization();
      const staff = await factories.user(organization.id);
      const member = await factories.member(organization.id);
      const plan = await factories.plan(organization.id);
      const membership = await factories.membership(organization.id, member.id, plan.id);
      return { organization, staff, member, plan, membership };
    },
  };
  return factories;
}

export type Factories = ReturnType<typeof createFactories>;
