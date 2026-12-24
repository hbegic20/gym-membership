import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDatabase, type DatabaseConnection } from '../src/client';
import {
  members,
  membershipHistory,
  memberships,
  organizations,
  payments,
  shifts,
  users,
} from '../src/schema';
import { ensureApiLogin } from '../src/seed/api-login';
import { seedDemoGym, type SeedSummary } from '../src/seed/demo-gym';
import { PG, rejectionOf } from './database-error';

const TODAY = '2026-12-24';
const SLUG = 'seed-test-gym';

let connection: DatabaseConnection;
let summary: SeedSummary;
let orgId: string;

const db = () => connection.db;

beforeAll(async () => {
  connection = createDatabase(inject('databaseUrl'));
  summary = await seedDemoGym(db(), { today: TODAY, slug: SLUG });
  const [organization] = await db()
    .select()
    .from(organizations)
    .where(eq(organizations.slug, SLUG));
  if (!organization) {
    throw new Error('Seed did not create the gym');
  }
  orgId = organization.id;
});

afterAll(async () => {
  await connection.close();
});

describe('seedDemoGym', () => {
  it('creates 50 members across every status', async () => {
    const rows = await db()
      .select({ status: members.status, count: sql<number>`count(*)::int` })
      .from(members)
      .where(eq(members.orgId, orgId))
      .groupBy(members.status);

    expect(Object.fromEntries(rows.map((row) => [row.status, row.count]))).toEqual({
      active: 25,
      expiring: 8,
      unpaid: 7,
      frozen: 4,
      pending: 6,
    });
    expect(summary).toMatchObject({ skipped: false, members: 50 });
  });

  it('numbers members 1 to 50 through the gym counter', async () => {
    const numbers = await db()
      .select({ memberNumber: members.memberNumber })
      .from(members)
      .where(eq(members.orgId, orgId))
      .orderBy(members.memberNumber);
    const [organization] = await db()
      .select({ next: organizations.nextMemberNumber })
      .from(organizations)
      .where(eq(organizations.id, orgId));

    expect(numbers.map((row) => row.memberNumber)).toEqual(
      Array.from({ length: 50 }, (_, index) => index + 1),
    );
    expect(organization?.next).toBe(51);
  });

  it('gives pending members no membership and everyone else exactly one', async () => {
    const rows = await db()
      .select({ status: members.status, memberships: sql<number>`count(${memberships.id})::int` })
      .from(members)
      .leftJoin(memberships, eq(memberships.memberId, members.id))
      .where(eq(members.orgId, orgId))
      .groupBy(members.id, members.status);

    for (const row of rows) {
      expect(row.memberships).toBe(row.status === 'pending' ? 0 : 1);
    }
  });

  it('matches each status to its membership dates', async () => {
    const rows = await db()
      .select({
        status: members.status,
        endsOn: memberships.endsOn,
        frozenUntil: memberships.frozenUntil,
      })
      .from(memberships)
      .innerJoin(members, eq(members.id, memberships.memberId))
      .where(eq(memberships.orgId, orgId));

    for (const row of rows) {
      if (row.status === 'active') expect(row.endsOn > '2026-12-31').toBe(true);
      if (row.status === 'expiring') {
        expect(row.endsOn >= '2026-12-21' && row.endsOn <= '2026-12-30').toBe(true);
      }
      if (row.status === 'unpaid') expect(row.endsOn < '2026-12-21').toBe(true);
      if (row.status === 'frozen') expect(row.frozenUntil).not.toBeNull();
    }
  });

  it('records one payment per membership plus a duplicate and its storno', async () => {
    const [counts] = await db()
      .select({
        total: sql<number>`count(*)::int`,
        stornos: sql<number>`count(${payments.stornoOf})::int`,
      })
      .from(payments)
      .where(eq(payments.orgId, orgId));
    const [storno] = await db()
      .select()
      .from(payments)
      .where(and(eq(payments.orgId, orgId), isNotNull(payments.stornoOf)));

    expect(counts).toEqual({ total: 46, stornos: 1 });
    expect(summary.payments).toBe(46);
    expect(storno?.stornoReason).toBe('Duplicate entry');
  });

  it("closes yesterday's shift with its cash and leaves today's open", async () => {
    const rows = await db().select().from(shifts).where(eq(shifts.orgId, orgId));
    const closed = rows.find((shift) => shift.closedAt !== null);
    const open = rows.filter((shift) => shift.closedAt === null);
    const [cash] = await db()
      .select({ sum: sql<number>`coalesce(sum(${payments.amountFeninga}), 0)::int` })
      .from(payments)
      .where(and(eq(payments.shiftId, closed?.id ?? ''), eq(payments.method, 'cash')));

    expect(open).toHaveLength(1);
    expect(closed?.cashExpectedFeninga).toBe(cash?.sum);
    expect(closed?.cashCountedFeninga).toBe((cash?.sum ?? 0) - 200);
  });

  it('creates English, lowercase .test logins only', async () => {
    const logins = await db().select().from(users).where(eq(users.orgId, orgId));

    expect(logins.map((user) => user.role).sort()).toEqual(
      ['owner', 'reception', ...Array(11).fill('member')].sort(),
    );
    for (const user of logins) {
      expect(user.email).toMatch(/^[a-z0-9]+@seed-test-gym\.test$/);
      expect(user.name).toMatch(/^[A-Za-z ]+$/);
    }
  });

  it('keeps personal data out of membership history', async () => {
    const history = await db()
      .select({ snapshot: membershipHistory.snapshot })
      .from(membershipHistory)
      .where(eq(membershipHistory.orgId, orgId));

    expect(history.length).toBeGreaterThan(0);
    for (const { snapshot } of history) {
      expect(Object.keys(snapshot as object).sort()).toEqual(
        ['endsOn', 'frozenUntil', 'planId', 'startsOn', 'visitsLeft'].sort(),
      );
    }
  });

  it('does nothing when the gym already exists', async () => {
    const again = await seedDemoGym(db(), { today: TODAY, slug: SLUG });
    const [count] = await db()
      .select({ count: sql<number>`count(*)::int` })
      .from(members)
      .where(eq(members.orgId, orgId));

    expect(again.skipped).toBe(true);
    expect(count?.count).toBe(50);
  });

  it('produces the same members for the same date', async () => {
    const names = await db()
      .select({ name: members.name })
      .from(members)
      .where(eq(members.orgId, orgId))
      .orderBy(members.memberNumber)
      .limit(3);
    await seedDemoGym(db(), { today: TODAY, slug: 'seed-test-gym-copy' });
    const [copy] = await db()
      .select()
      .from(organizations)
      .where(eq(organizations.slug, 'seed-test-gym-copy'));
    const copyNames = await db()
      .select({ name: members.name })
      .from(members)
      .where(eq(members.orgId, copy?.id ?? ''))
      .orderBy(members.memberNumber)
      .limit(3);

    expect(copyNames).toEqual(names);
  });
});

describe('ensureApiLogin', () => {
  const OWNER = 'test_owner';

  async function connectAs(user: string, password: string) {
    const url = new URL(inject('databaseUrl'));
    url.username = user;
    url.password = password;
    const login = createDatabase(url.toString(), { maxConnections: 1 });
    try {
      return await login.db.execute<{ user: string }>(sql`select current_user as user`);
    } finally {
      await login.close();
    }
  }

  it('creates a login that can sign in, belongs to gym_app and cannot change payments', async () => {
    const result = await ensureApiLogin(
      db(),
      { user: 'gym_api_test', password: "pa'ss word" },
      OWNER,
    );

    const signedIn = await connectAs('gym_api_test', "pa'ss word");
    const membership = await db().execute<{ member: boolean }>(
      sql`select pg_has_role('gym_api_test', 'gym_app', 'member') as member`,
    );
    const error = await rejectionOf(
      db().transaction(async (tx) => {
        await tx.execute(sql`set local role gym_api_test`);
        await tx.execute(sql`delete from payments`);
      }),
    );

    expect(result).toBe('created');
    expect(signedIn.rows[0]?.user).toBe('gym_api_test');
    expect(membership.rows[0]?.member).toBe(true);
    expect(error.code).toBe(PG.insufficientPrivilege);
  });

  it('updates the password when the login already exists', async () => {
    await ensureApiLogin(db(), { user: 'gym_api_rotate', password: 'first' }, OWNER);

    const result = await ensureApiLogin(
      db(),
      { user: 'gym_api_rotate', password: 'second' },
      OWNER,
    );

    expect(result).toBe('updated');
    expect((await connectAs('gym_api_rotate', 'second')).rows[0]?.user).toBe('gym_api_rotate');
    await expect(connectAs('gym_api_rotate', 'first')).rejects.toThrow();
  });

  it('stores a SCRAM verifier, never the plain password', async () => {
    await ensureApiLogin(db(), { user: 'gym_api_scram', password: 'plain-text' }, OWNER);

    const stored = await db().execute<{ password: string }>(
      sql`select rolpassword as password from pg_catalog.pg_authid where rolname = 'gym_api_scram'`,
    );

    expect(stored.rows[0]?.password).toMatch(/^SCRAM-SHA-256\$4096:/);
    expect(stored.rows[0]?.password).not.toContain('plain-text');
  });

  it.each(['gym_app', 'readonly', 'pg_monitor', OWNER])(
    'refuses the protected role %s',
    async (user) => {
      await expect(ensureApiLogin(db(), { user, password: 'x' }, OWNER)).rejects.toThrow(
        'protected',
      );
    },
  );

  it.each([
    ['a superuser', sql`create role gym_api_super superuser`, 'gym_api_super'],
    ['a role that can create roles', sql`create role gym_api_admin createrole`, 'gym_api_admin'],
    [
      'a role in another group',
      sql`create role gym_api_grouped in role pg_monitor`,
      'gym_api_grouped',
    ],
  ])('refuses to change %s', async (_case, create, user) => {
    await db().execute(create);

    await expect(ensureApiLogin(db(), { user, password: 'x' }, OWNER)).rejects.toThrow(
      'admin rights',
    );
  });

  it.each(['x'.repeat(64), 'Gym-API', 'gym api', ''])(
    'refuses the login name "%s"',
    async (user) => {
      await expect(ensureApiLogin(db(), { user, password: 'x' }, OWNER)).rejects.toThrow(
        'not a valid API login name',
      );
    },
  );

  it('reports a failure without the password', async () => {
    const error = await ensureApiLogin(
      db(),
      { user: 'public', password: 'secret-value' },
      OWNER,
    ).catch((caught: unknown) => caught);

    expect(String(error)).toContain('SQLSTATE');
    expect(String(error)).not.toContain('secret-value');
    expect(String(error)).not.toContain('SCRAM');
  });
});
