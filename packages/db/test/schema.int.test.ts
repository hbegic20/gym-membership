import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDatabase, type Database, type DatabaseConnection } from '../src/client';
import { newId } from '../src/schema/columns';
import {
  accounts,
  auditLog,
  members,
  membershipHistory,
  memberships,
  payments,
  shifts,
} from '../src/schema';
import { PG, rejectionOf } from './database-error';
import { createFactories, type Factories } from './factories';

let connection: DatabaseConnection;
let make: Factories;

beforeAll(() => {
  connection = createDatabase(inject('databaseUrl'));
  make = createFactories(connection.db);
});

afterAll(async () => {
  await connection.close();
});

const db = () => connection.db;

function migrationsInJournal(): number {
  const journal = JSON.parse(
    readFileSync(new URL('../migrations/meta/_journal.json', import.meta.url), 'utf8'),
  ) as { entries: unknown[] };
  return journal.entries.length;
}

describe('migrations', () => {
  it('applies every migration to an empty database', async () => {
    const result = await db().execute(
      sql`select count(*)::int as applied from drizzle.__drizzle_migrations`,
    );
    expect(migrationsInJournal()).toBeGreaterThan(0);
    expect(result.rows[0]).toEqual({ applied: migrationsInJournal() });
  });
});

describe('org isolation', () => {
  it('rejects a payment for a member of another gym', async () => {
    const gymA = await make.gym();
    const gymB = await make.gym();

    const error = await rejectionOf(
      make.payment(gymA.organization.id, gymB.member.id, gymA.staff.id),
    );

    expect(error).toMatchObject({
      code: PG.foreignKeyViolation,
      constraint: 'payments_member_same_org_fk',
    });
  });

  it('rejects a payment taken by staff of another gym', async () => {
    const gymA = await make.gym();
    const gymB = await make.gym();

    const error = await rejectionOf(
      make.payment(gymA.organization.id, gymA.member.id, gymB.staff.id),
    );

    expect(error).toMatchObject({ constraint: 'payments_taken_by_same_org_fk' });
  });

  it('rejects a membership on a plan of another gym', async () => {
    const gymA = await make.gym();
    const gymB = await make.gym();

    const error = await rejectionOf(
      make.membership(gymA.organization.id, gymA.member.id, gymB.plan.id),
    );

    expect(error).toMatchObject({ constraint: 'memberships_plan_same_org_fk' });
  });

  it('rejects linking a member to a login of another gym', async () => {
    const gymA = await make.gym();
    const gymB = await make.gym();

    const error = await rejectionOf(make.member(gymA.organization.id, { userId: gymB.staff.id }));

    expect(error).toMatchObject({ constraint: 'members_user_same_org_fk' });
  });

  it('rejects a storno that points at a payment of another gym', async () => {
    const gymA = await make.gym();
    const gymB = await make.gym();
    const paymentB = await make.payment(gymB.organization.id, gymB.member.id, gymB.staff.id);

    const error = await rejectionOf(
      make.payment(gymA.organization.id, gymA.member.id, gymA.staff.id, {
        amountFeninga: -5000,
        stornoOf: paymentB.id,
        stornoReason: 'Wrong amount',
      }),
    );

    expect(error.code).toBe(PG.invalidStorno);
    expect(error.message).toContain('not found');
  });
  it("rejects a payment that extends another member's membership", async () => {
    const gym = await make.gym();
    const otherMember = await make.member(gym.organization.id);

    const error = await rejectionOf(
      make.payment(gym.organization.id, otherMember.id, gym.staff.id, {
        membershipId: gym.membership.id,
      }),
    );

    expect(error).toMatchObject({
      code: PG.foreignKeyViolation,
      constraint: 'payments_membership_same_member_fk',
    });
  });
});

describe('append-only tables', () => {
  it('rejects updating a payment', async () => {
    const gym = await make.gym();
    const payment = await make.payment(gym.organization.id, gym.member.id, gym.staff.id);

    const error = await rejectionOf(
      db().update(payments).set({ amountFeninga: 1 }).where(eq(payments.id, payment.id)),
    );

    expect(error.code).toBe(PG.appendOnly);
  });

  it('rejects deleting a payment', async () => {
    const gym = await make.gym();
    const payment = await make.payment(gym.organization.id, gym.member.id, gym.staff.id);

    const error = await rejectionOf(db().delete(payments).where(eq(payments.id, payment.id)));

    expect(error.code).toBe(PG.appendOnly);
  });

  it.each(['payments', 'audit_log', 'membership_history'])(
    'rejects truncating %s',
    async (table) => {
      const error = await rejectionOf(db().execute(sql`truncate ${sql.identifier(table)} cascade`));

      expect(error.code).toBe(PG.appendOnly);
    },
  );

  it('rejects changing or deleting an audit entry', async () => {
    const gym = await make.gym();
    const entry = await make.auditEntry(gym.organization.id, gym.member.id);

    const update = await rejectionOf(
      db().update(auditLog).set({ action: 'edited' }).where(eq(auditLog.id, entry.id)),
    );
    const remove = await rejectionOf(db().delete(auditLog).where(eq(auditLog.id, entry.id)));

    expect([update.code, remove.code]).toEqual([PG.appendOnly, PG.appendOnly]);
  });

  it('rejects changing membership history', async () => {
    const gym = await make.gym();
    const entry = await make.historyEntry(gym.organization.id, gym.membership.id);

    const error = await rejectionOf(
      db()
        .update(membershipHistory)
        .set({ change: 'corrected' })
        .where(eq(membershipHistory.id, entry.id)),
    );

    expect(error.code).toBe(PG.appendOnly);
  });
});

describe('storno', () => {
  async function paidGym() {
    const gym = await make.gym();
    const payment = await make.payment(gym.organization.id, gym.member.id, gym.staff.id, {
      amountFeninga: 5000,
      method: 'cash',
    });
    const storno = (overrides: Parameters<Factories['payment']>[3] = {}) =>
      make.payment(gym.organization.id, gym.member.id, gym.staff.id, {
        amountFeninga: -5000,
        method: 'cash',
        stornoOf: payment.id,
        stornoReason: 'Duplicate entry',
        ...overrides,
      });
    return { gym, payment, storno };
  }

  it('records a storno that reverses the original payment', async () => {
    const { payment, storno } = await paidGym();

    const reversal = await storno();

    expect(reversal).toMatchObject({ stornoOf: payment.id, amountFeninga: -5000 });
  });

  it('rejects a second storno of the same payment', async () => {
    const { storno } = await paidGym();
    await storno();

    const error = await rejectionOf(storno());

    expect(error).toMatchObject({
      code: PG.uniqueViolation,
      constraint: 'payments_one_storno_per_payment',
    });
  });

  it('rejects two stornos of the same payment sent at the same time', async () => {
    const { storno } = await paidGym();

    const results = await Promise.allSettled([storno(), storno()]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });

  it('rejects a storno of a storno', async () => {
    const { gym, storno } = await paidGym();
    const reversal = await storno();

    const error = await rejectionOf(
      make.payment(gym.organization.id, gym.member.id, gym.staff.id, {
        amountFeninga: 5000,
        stornoOf: reversal.id,
        stornoReason: 'Reverse the storno',
      }),
    );

    expect(error.code).toBe(PG.invalidStorno);
    expect(error.message).toContain('cannot be stornoed');
  });

  it.each([
    ['a different amount', { amountFeninga: -4000 }],
    ['a different method', { method: 'card' as const }],
    ['a positive amount', { amountFeninga: 5000 }],
  ])('rejects a storno with %s', async (_case, overrides) => {
    const { storno } = await paidGym();

    const error = await rejectionOf(storno(overrides));

    expect(error.code).toBe(PG.invalidStorno);
  });

  it.each([
    ['no reason', { stornoReason: null }, 'payments_storno_shape'],
    ['a reason under 3 characters', { stornoReason: '  x ' }, 'payments_storno_reason_length'],
  ])('rejects a storno with %s', async (_case, overrides, constraint) => {
    const { storno } = await paidGym();

    const error = await rejectionOf(storno(overrides));

    expect(error).toMatchObject({ code: PG.checkViolation, constraint });
  });
});

describe('storno cannot skip the checks', () => {
  it('rejects a storno that points at itself', async () => {
    const gym = await make.gym();
    const paymentId = newId();

    const error = await rejectionOf(
      make.payment(gym.organization.id, gym.member.id, gym.staff.id, {
        id: paymentId,
        amountFeninga: -999_999,
        stornoOf: paymentId,
        stornoReason: 'Points at itself',
      }),
    );

    expect(error.code).toBe(PG.invalidStorno);
  });

  it('rejects a storno inserted before its original in one statement', async () => {
    const gym = await make.gym();
    const originalId = newId();
    const row = {
      orgId: gym.organization.id,
      memberId: gym.member.id,
      takenBy: gym.staff.id,
    };

    const error = await rejectionOf(
      db()
        .insert(payments)
        .values([
          {
            ...row,
            amountFeninga: -1,
            method: 'card',
            stornoOf: originalId,
            stornoReason: 'Before the original',
            idempotencyKey: `key-${newId()}`,
          },
          {
            ...row,
            id: originalId,
            amountFeninga: 5000,
            method: 'cash',
            idempotencyKey: `key-${newId()}`,
          },
        ]),
    );

    expect(error.code).toBe(PG.invalidStorno);
  });

  it('rejects a storno of a payment that does not exist', async () => {
    const gym = await make.gym();

    const error = await rejectionOf(
      make.payment(gym.organization.id, gym.member.id, gym.staff.id, {
        amountFeninga: -5000,
        stornoOf: newId(),
        stornoReason: 'Missing original',
      }),
    );

    expect(error.code).toBe(PG.invalidStorno);
  });

  it('rejects a storno that moves the payment to another membership', async () => {
    const gym = await make.gym();
    const original = await make.payment(gym.organization.id, gym.member.id, gym.staff.id, {
      membershipId: gym.membership.id,
    });

    const error = await rejectionOf(
      make.payment(gym.organization.id, gym.member.id, gym.staff.id, {
        amountFeninga: -5000,
        stornoOf: original.id,
        stornoReason: 'Without membership',
      }),
    );

    expect(error.code).toBe(PG.invalidStorno);
  });
});

describe('the gym_app role used by the API', () => {
  const asApp = (
    work: (tx: Parameters<Parameters<Database['transaction']>[0]>[0]) => Promise<unknown>,
  ) =>
    db().transaction(async (tx) => {
      await tx.execute(sql`set local role gym_app`);
      return work(tx);
    });

  it.each([
    [
      'update',
      (paymentId: string) => sql`update payments set amount_feninga = 1 where id = ${paymentId}`,
    ],
    ['delete', (paymentId: string) => sql`delete from payments where id = ${paymentId}`],
    ['truncate', () => sql`truncate payments`],
    ['disable the triggers of', () => sql`alter table payments disable trigger user`],
  ])('cannot %s payments', async (_action, statement) => {
    const gym = await make.gym();
    const payment = await make.payment(gym.organization.id, gym.member.id, gym.staff.id);

    const error = await rejectionOf(asApp((tx) => tx.execute(statement(payment.id))));

    expect(error.code).toBe(PG.insufficientPrivilege);
  });

  it.each(['audit_log', 'membership_history'])('cannot update or delete %s', async (table) => {
    const update = await rejectionOf(
      asApp((tx) => tx.execute(sql`update ${sql.identifier(table)} set id = id`)),
    );
    const remove = await rejectionOf(
      asApp((tx) => tx.execute(sql`delete from ${sql.identifier(table)}`)),
    );

    expect([update.code, remove.code]).toEqual([
      PG.insufficientPrivilege,
      PG.insufficientPrivilege,
    ]);
  });

  it('can still record payments and update members', async () => {
    const gym = await make.gym();

    await asApp(async (tx) => {
      await tx.insert(payments).values({
        orgId: gym.organization.id,
        memberId: gym.member.id,
        takenBy: gym.staff.id,
        amountFeninga: 5000,
        method: 'cash',
        idempotencyKey: `key-${newId()}`,
      });
      await tx.update(members).set({ phone: '061 000 000' }).where(eq(members.id, gym.member.id));
    });

    const [member] = await db().select().from(members).where(eq(members.id, gym.member.id));
    expect(member?.phone).toBe('061 000 000');
  });

  it('can record a storno, which the storno check must allow without extra privileges', async () => {
    const gym = await make.gym();
    const payment = await make.payment(gym.organization.id, gym.member.id, gym.staff.id, {
      amountFeninga: 5000,
      method: 'cash',
    });

    await asApp((tx) =>
      tx.insert(payments).values({
        orgId: gym.organization.id,
        memberId: gym.member.id,
        takenBy: gym.staff.id,
        amountFeninga: -5000,
        method: 'cash',
        stornoOf: payment.id,
        stornoReason: 'Duplicate entry',
        idempotencyKey: `key-${newId()}`,
      }),
    );

    const rows = await db().select().from(payments).where(eq(payments.stornoOf, payment.id));
    expect(rows).toHaveLength(1);
  });
});

describe('payments', () => {
  it.each([0, -100])('rejects a regular payment of %i feninga', async (amountFeninga) => {
    const gym = await make.gym();

    const error = await rejectionOf(
      make.payment(gym.organization.id, gym.member.id, gym.staff.id, { amountFeninga }),
    );

    expect(error).toMatchObject({ code: PG.checkViolation, constraint: 'payments_storno_shape' });
  });

  it('rejects the same idempotency key twice in one gym', async () => {
    const gym = await make.gym();
    const key = 'double-click-key';
    await make.payment(gym.organization.id, gym.member.id, gym.staff.id, { idempotencyKey: key });

    const error = await rejectionOf(
      make.payment(gym.organization.id, gym.member.id, gym.staff.id, { idempotencyKey: key }),
    );

    expect(error).toMatchObject({
      code: PG.uniqueViolation,
      constraint: 'payments_org_id_idempotency_key_unique',
    });
  });

  it('allows the same idempotency key in two gyms', async () => {
    const gymA = await make.gym();
    const gymB = await make.gym();
    const key = 'shared-client-key';

    await make.payment(gymA.organization.id, gymA.member.id, gymA.staff.id, {
      idempotencyKey: key,
    });
    const second = await make.payment(gymB.organization.id, gymB.member.id, gymB.staff.id, {
      idempotencyKey: key,
    });

    expect(second.idempotencyKey).toBe(key);
  });
});

describe('shifts', () => {
  it('allows only one open shift per staff member', async () => {
    const gym = await make.gym();
    await make.shift(gym.organization.id, gym.staff.id);

    const error = await rejectionOf(make.shift(gym.organization.id, gym.staff.id));

    expect(error).toMatchObject({
      code: PG.uniqueViolation,
      constraint: 'shifts_one_open_per_staff',
    });
  });

  it('closes a shift whose expected cash is negative after a storno', async () => {
    const gym = await make.gym();
    const shift = await make.shift(gym.organization.id, gym.staff.id);

    const [closed] = await db()
      .update(shifts)
      .set({ closedAt: sql`now()`, cashExpectedFeninga: -5000, cashCountedFeninga: 0 })
      .where(eq(shifts.id, shift.id))
      .returning();

    expect(closed?.cashExpectedFeninga).toBe(-5000);
  });

  it('allows a new shift once the previous one is closed', async () => {
    const gym = await make.gym();
    const first = await make.shift(gym.organization.id, gym.staff.id);
    await db()
      .update(shifts)
      .set({ closedAt: sql`now()`, cashExpectedFeninga: 10_000, cashCountedFeninga: 10_000 })
      .where(eq(shifts.id, first.id));

    const second = await make.shift(gym.organization.id, gym.staff.id);

    expect(second.closedAt).toBeNull();
  });

  it('rejects closing a shift without counting the cash', async () => {
    const gym = await make.gym();
    const shift = await make.shift(gym.organization.id, gym.staff.id);

    const error = await rejectionOf(
      db()
        .update(shifts)
        .set({ closedAt: sql`now()` })
        .where(eq(shifts.id, shift.id)),
    );

    expect(error).toMatchObject({ constraint: 'shifts_counted_when_closed' });
  });
});

describe('checks on plain columns', () => {
  it('rejects a membership that ends before it starts', async () => {
    const gym = await make.gym();

    const error = await rejectionOf(
      make.membership(gym.organization.id, gym.member.id, gym.plan.id, {
        startsOn: '2026-12-10',
        endsOn: '2026-12-09',
      }),
    );

    expect(error).toMatchObject({ constraint: 'memberships_ends_after_start' });
  });

  it('rejects a negative plan price', async () => {
    const gym = await make.gym();

    const error = await rejectionOf(make.plan(gym.organization.id, { priceFeninga: -1 }));

    expect(error).toMatchObject({ constraint: 'plans_price_not_negative' });
  });

  it.each([
    ['a visits plan without a validity', { type: 'visits' as const, validDays: null }],
    ['a days plan with a validity', { type: 'days' as const, validDays: 60 }],
  ])('rejects %s', async (_case, overrides) => {
    const gym = await make.gym();

    const error = await rejectionOf(make.plan(gym.organization.id, overrides));

    expect(error).toMatchObject({ constraint: 'plans_valid_days_for_visits' });
  });

  it.each([0, 367])('rejects a visits plan valid for %i days', async (validDays) => {
    const gym = await make.gym();

    const error = await rejectionOf(
      make.plan(gym.organization.id, { type: 'visits', length: 12, validDays }),
    );

    expect(error).toMatchObject({ constraint: 'plans_valid_days_range' });
  });

  it('rejects an email with capital letters', async () => {
    const gym = await make.gym();

    const error = await rejectionOf(make.user(gym.organization.id, { email: 'Ana@Example.com' }));

    expect(error).toMatchObject({ constraint: 'users_email_lowercase' });
  });

  it.each(['Bugojno Fit', '-gym', 'gym-', 'gym--fit'])('rejects the slug "%s"', async (slug) => {
    const error = await rejectionOf(make.organization({ slug }));

    expect(error).toMatchObject({ constraint: 'organizations_slug_format' });
  });

  it('rejects the same member number twice in one gym', async () => {
    const gym = await make.gym();

    const error = await rejectionOf(
      make.member(gym.organization.id, { memberNumber: gym.member.memberNumber }),
    );

    expect(error).toMatchObject({ constraint: 'members_org_id_member_number_unique' });
  });
});

describe('database clock', () => {
  it('sets updated_at with the database clock, not the API server clock', async () => {
    const gym = await make.gym();

    const result = await db().transaction(async (tx) => {
      await tx.update(members).set({ phone: '061 111 111' }).where(eq(members.id, gym.member.id));
      return tx.execute(
        sql`select updated_at = now() as from_database from members where id = ${gym.member.id}`,
      );
    });

    expect(result.rows[0]).toEqual({ from_database: true });
  });

  it('closes a shift in the same transaction it was opened', async () => {
    const gym = await make.gym();

    const closed = await db().transaction(async (tx) => {
      const [opened] = await tx
        .insert(shifts)
        .values({ orgId: gym.organization.id, staffId: gym.staff.id })
        .returning();
      if (!opened) {
        throw new Error('Shift was not opened');
      }
      return tx
        .update(shifts)
        .set({ closedAt: sql`now()`, cashExpectedFeninga: 0, cashCountedFeninga: 0 })
        .where(eq(shifts.id, opened.id))
        .returning();
    });

    expect(closed[0]?.closedAt).toEqual(closed[0]?.openedAt);
  });
});

describe('calendar dates', () => {
  it('stores and returns a membership end date exactly as written', async () => {
    const gym = await make.gym();
    const membership = await make.membership(gym.organization.id, gym.member.id, gym.plan.id, {
      startsOn: '2026-12-22',
      endsOn: '2027-01-21',
    });

    const [stored] = await db().select().from(memberships).where(eq(memberships.id, membership.id));

    expect(stored).toMatchObject({ startsOn: '2026-12-22', endsOn: '2027-01-21' });
  });
});

describe('auth tables', () => {
  it('rejects linking the same external account to two users', async () => {
    const gym = await make.gym();
    const second = await make.user(gym.organization.id);
    const account = { providerId: 'credential', accountId: 'shared-identity' };
    await db()
      .insert(accounts)
      .values({ ...account, userId: gym.staff.id });

    const error = await rejectionOf(
      db()
        .insert(accounts)
        .values({ ...account, userId: second.id }),
    );

    expect(error).toMatchObject({
      code: PG.uniqueViolation,
      constraint: 'accounts_provider_account_unique',
    });
  });
});
