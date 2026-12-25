import type { Database } from '../../src/client';
import { createHash, randomBytes } from 'node:crypto';
import {
  auditLog,
  checkins,
  credentials,
  devices,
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
const nextSuffix = () =>
  `${Date.now().toString(36)}${(sequence++).toString(36)}${randomBytes(3).toString('hex')}`;
const nextCode = () => `CARD-${nextSuffix().toUpperCase()}`;
const nextQrHandle = () => randomBytes(8).readBigUInt64BE().toString().padStart(11, '0').slice(-11);
const newTokenHash = () => createHash('sha256').update(randomBytes(32)).digest('hex');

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
            name: 'Monthly',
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

    device: async (orgId: string, createdBy: string, overrides: Insert<typeof devices> = {}) =>
      only(
        await db
          .insert(devices)
          .values({
            orgId,
            createdBy,
            name: 'Front desk',
            kind: 'reception_pc',
            tokenHash: newTokenHash(),
            ...overrides,
          })
          .returning(),
      ),

    card: async (orgId: string, memberId: string, overrides: Insert<typeof credentials> = {}) =>
      only(
        await db
          .insert(credentials)
          .values({ orgId, memberId, type: 'card', code: nextCode(), ...overrides })
          .returning(),
      ),

    qrCredential: async (
      orgId: string,
      memberId: string,
      overrides: Insert<typeof credentials> = {},
    ) =>
      only(
        await db
          .insert(credentials)
          .values({
            orgId,
            memberId,
            type: 'qr',
            qrHandle: nextQrHandle(),
            qrSecret: 'v1.iv.ciphertext.tag',
            ...overrides,
          })
          .returning(),
      ),

    checkin: async (orgId: string, memberId: string, overrides: Insert<typeof checkins> = {}) =>
      only(
        await db
          .insert(checkins)
          .values({
            orgId,
            memberId,
            method: 'card',
            result: 'ok',
            reason: 'active',
            idempotencyKey: `key-${nextSuffix()}`,
            ...overrides,
          })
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
