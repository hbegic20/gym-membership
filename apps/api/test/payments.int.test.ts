import {
  auditLog,
  createDatabase,
  membershipHistory,
  memberships,
  payments,
  type DatabaseConnection,
} from '@gym/db';
import {
  addDays,
  calendarToday,
  type Member,
  type PaymentList,
  type Plan,
  type RecordedPayment,
} from '@gym/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { signInAs } from './auth-helpers';
import { FakeEmailSender } from './fake-email-sender';
import { APP_URL, startApp, testConfig } from './test-app';
import { createTestGym, type TestGym } from './test-gym';

const inbox = new FakeEmailSender();
let app: NestExpressApplication;
let owner: DatabaseConnection;
let gym: TestGym;
let otherGym: TestGym;
let ownerCookie: string;
let receptionCookie: string;
let receptionId: string;
let colleagueCookie: string;
let trainerCookie: string;
let memberCookie: string;
let otherOwnerCookie: string;
let monthly: Plan;
let twelveVisits: Plan;
let otherGymPlan: Plan;
let sequence = 0;

const server = () => app.getHttpServer();
const MISSING_ID = '019b1a2c-3d4e-7f00-8a00-0000000000ff';
const today = () => calendarToday();

const as = (cookie: string) => ({
  get: (path: string) => request(server()).get(`/api/v1${path}`).set('Cookie', cookie),
  post: (path: string, body?: object) =>
    request(server())
      .post(`/api/v1${path}`)
      .set('Cookie', cookie)
      .set('Origin', APP_URL)
      .send(body),
});

const key = () => `key-${randomUUID()}`;

async function createPlan(cookie: string, body: object): Promise<Plan> {
  sequence += 1;
  const response = await as(cookie)
    .post('/plans', { ...body, name: `Plan ${sequence}` })
    .expect(201);
  return response.body as Plan;
}

async function createMember(cookie = receptionCookie): Promise<Member> {
  const response = await as(cookie).post('/members', { name: 'Alex Adams' }).expect(201);
  return response.body as Member;
}

function payFor(member: Member, plan = monthly, overrides: object = {}) {
  return {
    memberId: member.id,
    planId: plan.id,
    amountFeninga: plan.priceFeninga,
    method: 'cash',
    idempotencyKey: key(),
    ...overrides,
  };
}

async function pay(member: Member, plan = monthly, cookie = receptionCookie) {
  const response = await as(cookie).post('/payments', payFor(member, plan)).expect(201);
  return response.body as RecordedPayment;
}

function storno(paymentId: string, cookie = receptionCookie, reason = 'Duplicate entry') {
  return as(cookie).post(`/payments/${paymentId}/storno`, { reason, idempotencyKey: key() });
}

async function memberOf(id: string): Promise<Member> {
  return (await as(receptionCookie).get(`/members/${id}`).expect(200)).body as Member;
}

async function paymentsOf(memberId: string) {
  return owner.db
    .select()
    .from(payments)
    .where(eq(payments.memberId, memberId))
    .orderBy(asc(payments.createdAt));
}

async function membershipsOf(memberId: string) {
  return owner.db
    .select()
    .from(memberships)
    .where(eq(memberships.memberId, memberId))
    .orderBy(asc(memberships.startsOn), asc(memberships.id));
}

async function insertPastPeriod(member: Member, endsOn: string, takenBy = receptionId) {
  const [membership] = await owner.db
    .insert(memberships)
    .values({
      orgId: gym.id,
      memberId: member.id,
      planId: monthly.id,
      startsOn: addDays(endsOn, -29),
      endsOn,
    })
    .returning();
  if (!membership) {
    throw new Error('Membership was not created');
  }
  const [payment] = await owner.db
    .insert(payments)
    .values({
      orgId: gym.id,
      memberId: member.id,
      membershipId: membership.id,
      amountFeninga: monthly.priceFeninga,
      method: 'cash',
      takenBy,
      idempotencyKey: key(),
      createdAt: new Date(`${addDays(endsOn, -29)}T09:00:00Z`),
    })
    .returning();
  if (!payment) {
    throw new Error('Payment was not created');
  }
  return { membership, payment };
}

async function insertRunningPack(member: Member, endsOn: string, visitsLeft: number) {
  const { membership } = await insertPastPeriod(member, endsOn);
  await owner.db
    .update(memberships)
    .set({ startsOn: addDays(today(), -5), visitsLeft })
    .where(eq(memberships.id, membership.id));
}

beforeAll(async () => {
  app = await startApp(testConfig(), inbox);
  owner = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 2 });
  gym = await createTestGym();
  otherGym = await createTestGym('Other Gym');
  ownerCookie = (await signInAs(server(), inbox, gym, 'owner')).cookie;
  const reception = await signInAs(server(), inbox, gym, 'reception');
  receptionCookie = reception.cookie;
  receptionId = reception.id;
  colleagueCookie = (await signInAs(server(), inbox, gym, 'reception')).cookie;
  trainerCookie = (await signInAs(server(), inbox, gym, 'trainer')).cookie;
  memberCookie = (await signInAs(server(), inbox, gym, 'member')).cookie;
  otherOwnerCookie = (await signInAs(server(), inbox, otherGym, 'owner')).cookie;
  monthly = await createPlan(ownerCookie, { priceFeninga: 5000, type: 'days', length: 30 });
  twelveVisits = await createPlan(ownerCookie, {
    priceFeninga: 4000,
    type: 'visits',
    length: 12,
    validDays: 60,
  });
  otherGymPlan = await createPlan(otherOwnerCookie, {
    priceFeninga: 5000,
    type: 'days',
    length: 30,
  });
});

afterAll(async () => {
  await app.close();
  await owner.close();
});

describe('recording a payment', () => {
  it('activates a pending member for the plan length and audits it all', async () => {
    const member = await createMember();

    const result = await pay(member);

    expect(result.payment).toMatchObject({
      memberId: member.id,
      amountFeninga: 5000,
      method: 'cash',
      takenBy: receptionId,
      stornoOf: null,
    });
    expect(result.membership).toMatchObject({
      startsOn: today(),
      endsOn: addDays(today(), 29),
      visitsLeft: null,
      cancelledAt: null,
    });
    expect(result.member).toMatchObject({ status: 'active', paidUntil: addDays(today(), 29) });
    expect(await memberOf(member.id)).toEqual(result.member);
    const entries = await owner.db
      .select()
      .from(auditLog)
      .where(inArray(auditLog.entityId, [result.payment.id, result.membership.id, member.id]))
      .orderBy(asc(auditLog.at), asc(auditLog.id));
    expect(entries.map((entry) => [entry.entity, entry.action])).toEqual([
      ['member', 'create'],
      ['payment', 'create'],
      ['membership', 'create'],
      ['member', 'update'],
    ]);
    expect(entries.every((entry) => entry.actorId === receptionId)).toBe(true);
    const history = await owner.db
      .select()
      .from(membershipHistory)
      .where(eq(membershipHistory.membershipId, result.membership.id));
    expect(history.map((row) => row.change)).toEqual(['created']);
  });

  it('gives a visits plan its visits for its valid days', async () => {
    const member = await createMember();

    const { membership } = await pay(member, twelveVisits);

    expect(membership).toMatchObject({ endsOn: addDays(today(), 59), visitsLeft: 12 });
  });

  it('continues an early renewal after the paid days', async () => {
    const member = await createMember();
    const first = await pay(member);

    const second = await pay(member);

    expect(second.membership.startsOn).toBe(addDays(first.membership.endsOn, 1));
    expect(second.member.paidUntil).toBe(second.membership.endsOn);
    const history = await owner.db
      .select()
      .from(membershipHistory)
      .where(eq(membershipHistory.membershipId, second.membership.id));
    expect(history.map((row) => row.change)).toEqual(['renewed']);
  });

  it('continues from the old end date within the grace days and starts today after them', async () => {
    const inGrace = await createMember();
    await insertPastPeriod(inGrace, addDays(today(), -3));
    const late = await createMember();
    await insertPastPeriod(late, addDays(today(), -4));

    const paidInGrace = await pay(inGrace);
    const paidLate = await pay(late);

    expect(paidInGrace.membership.startsOn).toBe(addDays(today(), -2));
    expect(paidLate.membership.startsOn).toBe(today());
  });

  it('starts a new visits pack today when the old pack has no visits left', async () => {
    const member = await createMember();
    await insertRunningPack(member, addDays(today(), 30), 0);

    const { membership, member: after } = await pay(member, twelveVisits);

    expect(membership.startsOn).toBe(today());
    expect(after.status).toBe('active');
  });

  it('starts a new pack today when the old pack has two visits left', async () => {
    const member = await createMember();
    await insertRunningPack(member, addDays(today(), 30), 2);

    const { membership, member: after } = await pay(member, twelveVisits);

    expect(membership.startsOn).toBe(today());
    expect(after.status).toBe('active');
    const history = await owner.db
      .select()
      .from(membershipHistory)
      .where(eq(membershipHistory.membershipId, membership.id));
    expect(history.map((row) => row.change)).toEqual(['created']);
  });

  it('keeps the newest pack as the latest when it ends before the old one', async () => {
    const member = await createMember();
    await insertRunningPack(member, addDays(today(), 40), 1);

    const { membership, member: after } = await pay(member);

    expect(membership).toMatchObject({ startsOn: today(), endsOn: addDays(today(), 29) });
    expect(after).toMatchObject({ status: 'active', paidUntil: addDays(today(), 40) });
    const next = await pay(member);
    expect(next.membership.startsOn).toBe(addDays(membership.endsOn, 1));
  });

  it('lets the newest payment be reversed when its pack ends before the old one', async () => {
    const member = await createMember();
    await insertRunningPack(member, addDays(today(), 40), 1);
    const { payment } = await pay(member);

    const reversed = (await storno(payment.id).expect(201)).body as RecordedPayment;

    expect(reversed.membership.cancelledAt).not.toBeNull();
    expect(reversed.member.paidUntil).toBe(addDays(today(), 40));
  });

  it('records one payment when the same request is sent twice at once', async () => {
    const member = await createMember();
    const body = payFor(member);

    const [first, second] = await Promise.all([
      as(receptionCookie).post('/payments', body),
      as(receptionCookie).post('/payments', body),
    ]);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(first.body.payment.id).toBe(second.body.payment.id);
    expect(await paymentsOf(member.id)).toHaveLength(1);
    expect(await membershipsOf(member.id)).toHaveLength(1);
  });

  it('refuses the same key for a different request', async () => {
    const member = await createMember();
    const body = payFor(member);
    await as(receptionCookie).post('/payments', body).expect(201);

    const response = await as(receptionCookie)
      .post('/payments', { ...body, method: 'card' })
      .expect(409);

    expect(response.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('refuses a key that was used for another member', async () => {
    const first = await createMember();
    const second = await createMember();
    const body = payFor(first);
    await as(receptionCookie).post('/payments', body).expect(201);

    const response = await as(receptionCookie)
      .post('/payments', { ...body, memberId: second.id })
      .expect(409);

    expect(response.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await paymentsOf(second.id)).toHaveLength(0);
  });

  it('chains two different payments for one member sent at once', async () => {
    const member = await createMember();

    await Promise.all([pay(member), pay(member)]);

    const periods = await membershipsOf(member.id);
    expect(periods).toHaveLength(2);
    expect(periods[0]?.startsOn).toBe(today());
    expect(periods[1]?.startsOn).toBe(addDays(periods[0]?.endsOn ?? '', 1));
  });

  it('refuses an amount that is not the price and says the price', async () => {
    const member = await createMember();

    const response = await as(receptionCookie)
      .post('/payments', payFor(member, monthly, { amountFeninga: 4500 }))
      .expect(409);

    expect(response.body).toMatchObject({
      code: 'PAYMENT_AMOUNT_MISMATCH',
      details: { priceFeninga: 5000 },
    });
    expect(await paymentsOf(member.id)).toHaveLength(0);
  });

  it('refuses an archived plan', async () => {
    const member = await createMember();
    const old = await createPlan(ownerCookie, { priceFeninga: 3000, type: 'days', length: 7 });
    await as(ownerCookie).post(`/plans/${old.id}/archive`).expect(200);

    const response = await as(receptionCookie).post('/payments', payFor(member, old)).expect(409);

    expect(response.body.code).toBe('PLAN_ARCHIVED');
  });

  it.each([
    ['a start date', { startsOn: '2026-12-01' }],
    ['the staff member', { takenBy: MISSING_ID }],
    ['an amount in decimals', { amountFeninga: 49.99 }],
    ['a short key', { idempotencyKey: 'short' }],
  ])('rejects %s in the body', async (_case, overrides) => {
    const member = await createMember();

    const response = await as(receptionCookie)
      .post('/payments', payFor(member, monthly, overrides))
      .expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });
});

describe('storno', () => {
  it('reverses the payment, cancels its period and moves the member back', async () => {
    const member = await createMember();
    const paid = await pay(member);

    const response = await storno(paid.payment.id).expect(201);
    const reversed = response.body as RecordedPayment;

    expect(reversed.payment).toMatchObject({
      amountFeninga: -5000,
      method: 'cash',
      stornoOf: paid.payment.id,
      stornoReason: 'Duplicate entry',
      membershipId: paid.membership.id,
    });
    expect(reversed.membership.cancelledAt).toEqual(expect.any(String));
    expect(reversed.member).toMatchObject({ status: 'pending', paidUntil: null });
    const rows = await paymentsOf(member.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: paid.payment.id, amountFeninga: 5000, stornoOf: null });
    const history = await owner.db
      .select()
      .from(membershipHistory)
      .where(eq(membershipHistory.membershipId, paid.membership.id))
      .orderBy(asc(membershipHistory.changedAt));
    expect(history.map((row) => row.change)).toEqual(['created', 'cancelled']);
    const [entry] = await owner.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, paid.payment.id), eq(auditLog.action, 'storno')));
    expect(entry).toMatchObject({ before: paid.payment, after: reversed.payment });
  });

  it('answers a retried storno with the first result', async () => {
    const member = await createMember();
    const paid = await pay(member);
    const body = { reason: 'Duplicate entry', idempotencyKey: key() };

    const first = await as(receptionCookie)
      .post(`/payments/${paid.payment.id}/storno`, body)
      .expect(201);
    const retry = await as(receptionCookie)
      .post(`/payments/${paid.payment.id}/storno`, body)
      .expect(201);

    expect(retry.body.payment.id).toBe(first.body.payment.id);
    expect(await paymentsOf(member.id)).toHaveLength(2);
  });

  it('allows one storno per payment, also when two arrive at once', async () => {
    const member = await createMember();
    const paid = await pay(member);

    const statuses = await Promise.all([storno(paid.payment.id), storno(paid.payment.id)]).then(
      (responses) => responses.map((response) => response.status).sort(),
    );

    expect(statuses).toEqual([201, 409]);
    const again = await storno(paid.payment.id).expect(409);
    expect(again.body.code).toBe('PAYMENT_ALREADY_STORNOED');
  });

  it('refuses to storno a storno', async () => {
    const member = await createMember();
    const paid = await pay(member);
    const reversed = (await storno(paid.payment.id).expect(201)).body as RecordedPayment;

    const response = await storno(reversed.payment.id).expect(422);

    expect(response.body.code).toBe('INVALID_STORNO');
  });

  it('reverses later periods first so no dates become wrong', async () => {
    const member = await createMember();
    const first = await pay(member);
    const second = await pay(member);

    const refused = await storno(first.payment.id).expect(409);
    expect(refused.body.code).toBe('STORNO_NOT_LATEST');

    await storno(second.payment.id).expect(201);
    const afterFirst = (await storno(first.payment.id).expect(201)).body as RecordedPayment;
    expect(afterFirst.member.status).toBe('pending');
  });

  it('leaves a renewed member active on the first period when the renewal is reversed', async () => {
    const member = await createMember();
    const first = await pay(member);
    const second = await pay(member);

    const reversed = (await storno(second.payment.id).expect(201)).body as RecordedPayment;

    expect(reversed.member).toMatchObject({
      status: 'active',
      paidUntil: first.membership.endsOn,
    });
  });

  it('refuses a short reason', async () => {
    const member = await createMember();
    const paid = await pay(member);

    await storno(paid.payment.id, receptionCookie, 'ab').expect(400);
  });
});

describe('who may storno', () => {
  it('lets reception storno only their own payments of today', async () => {
    const member = await createMember();
    const paid = await pay(member);

    const colleague = await storno(paid.payment.id, colleagueCookie).expect(403);
    expect(colleague.body.code).toBe('STORNO_NOT_ALLOWED');

    await storno(paid.payment.id, receptionCookie).expect(201);
  });

  it('keeps reception from reversing an earlier day, but lets the owner', async () => {
    const member = await createMember();
    const { payment } = await insertPastPeriod(member, addDays(today(), 20));

    const response = await storno(payment.id, receptionCookie).expect(403);
    expect(response.body.code).toBe('STORNO_NOT_ALLOWED');

    await storno(payment.id, ownerCookie).expect(201);
  });

  it('lets the owner reverse a colleague’s payment of today', async () => {
    const member = await createMember();
    const paid = await pay(member, monthly, colleagueCookie);

    await storno(paid.payment.id, ownerCookie).expect(201);
  });
});

describe('listing payments', () => {
  it('lists a member’s payments and stornos newest first and pages them', async () => {
    const member = await createMember();
    const first = await pay(member);
    const second = await pay(member);
    const reversed = (await storno(second.payment.id).expect(201)).body as RecordedPayment;

    const page = (
      await as(receptionCookie).get(`/payments?memberId=${member.id}&limit=2`).expect(200)
    ).body as PaymentList;
    const rest = (
      await as(receptionCookie)
        .get(`/payments?memberId=${member.id}&limit=2&cursor=${page.nextCursor ?? ''}`)
        .expect(200)
    ).body as PaymentList;

    expect([...page.items, ...rest.items].map((payment) => payment.id)).toEqual([
      reversed.payment.id,
      second.payment.id,
      first.payment.id,
    ]);
    expect(rest.nextCursor).toBeNull();
  });

  it('names the plan of each payment and of its storno', async () => {
    const member = await createMember();
    const days = await pay(member);
    const visits = await pay(member, twelveVisits);
    const reversed = (await storno(visits.payment.id).expect(201)).body as RecordedPayment;

    const list = (await as(receptionCookie).get(`/payments?memberId=${member.id}`).expect(200))
      .body as PaymentList;

    expect(list.items.map((payment) => [payment.id, payment.planName])).toEqual([
      [reversed.payment.id, twelveVisits.name],
      [visits.payment.id, twelveVisits.name],
      [days.payment.id, monthly.name],
    ]);
  });

  it('leaves the plan name empty for a payment without a membership', async () => {
    const member = await createMember();
    const [loose] = await owner.db
      .insert(payments)
      .values({
        orgId: gym.id,
        memberId: member.id,
        amountFeninga: 100,
        method: 'card',
        takenBy: receptionId,
        idempotencyKey: key(),
      })
      .returning();

    const list = (await as(receptionCookie).get(`/payments?memberId=${member.id}`).expect(200))
      .body as PaymentList;

    expect(list.items).toEqual([expect.objectContaining({ id: loose?.id, planName: null })]);
  });

  it('counts the day from midnight in Sarajevo, not UTC', async () => {
    const member = await createMember();
    const membership = (await pay(member)).membership;
    const at = async (instant: string) => {
      const [row] = await owner.db
        .insert(payments)
        .values({
          orgId: gym.id,
          memberId: member.id,
          membershipId: membership.id,
          amountFeninga: 100,
          method: 'card',
          takenBy: receptionId,
          idempotencyKey: key(),
          createdAt: new Date(instant),
        })
        .returning();
      return row?.id;
    };
    const lateOn24th = await at('2025-12-24T22:30:00Z');
    const earlyOn25th = await at('2025-12-24T23:30:00Z');

    const christmas = (
      await as(receptionCookie).get(`/payments?date=2025-12-25&memberId=${member.id}`).expect(200)
    ).body as PaymentList;
    const christmasEve = (
      await as(receptionCookie).get(`/payments?date=2025-12-24&memberId=${member.id}`).expect(200)
    ).body as PaymentList;

    expect(christmas.items.map((payment) => payment.id)).toEqual([earlyOn25th]);
    expect(christmasEve.items.map((payment) => payment.id)).toEqual([lateOn24th]);
  });

  it.each(['date=2025-02-30', 'memberId=nope', 'cursor=forged', 'limit=0', 'orgId=x'])(
    'rejects the query %s',
    async (query) => {
      await as(receptionCookie).get(`/payments?${query}`).expect(400);
    },
  );
});

describe('who may do what', () => {
  it('keeps trainers, members and signed-out visitors out', async () => {
    const member = await createMember();
    const paid = await pay(member);

    for (const cookie of [trainerCookie, memberCookie]) {
      await as(cookie).get('/payments').expect(403);
      await as(cookie).post('/payments', payFor(member)).expect(403);
      await storno(paid.payment.id, cookie).expect(403);
    }
    await request(server()).get('/api/v1/payments').expect(401);
  });
});

describe('org isolation', () => {
  it('never pays for, reverses or lists across gyms', async () => {
    const member = await createMember();
    const paid = await pay(member);

    const foreignMember = await as(otherOwnerCookie)
      .post('/payments', payFor(member, otherGymPlan))
      .expect(404);
    expect(foreignMember.body.code).toBe('MEMBER_NOT_FOUND');

    const foreignPlan = await as(receptionCookie)
      .post('/payments', payFor(member, otherGymPlan))
      .expect(404);
    expect(foreignPlan.body.code).toBe('PLAN_NOT_FOUND');

    const foreignStorno = await storno(paid.payment.id, otherOwnerCookie).expect(404);
    expect(foreignStorno.body.code).toBe('PAYMENT_NOT_FOUND');

    const list = (await as(otherOwnerCookie).get('/payments?limit=100').expect(200))
      .body as PaymentList;
    expect(list.items.map((payment) => payment.id)).not.toContain(paid.payment.id);
    const byMember = (await as(otherOwnerCookie).get(`/payments?memberId=${member.id}`).expect(200))
      .body as PaymentList;
    expect(byMember.items).toEqual([]);
    expect(await paymentsOf(member.id)).toHaveLength(1);
  });

  it('names only the gym’s own plans in its list', async () => {
    const member = await createMember();
    await pay(member);
    const foreignMember = await createMember(otherOwnerCookie);
    const foreignPaid = await pay(foreignMember, otherGymPlan, otherOwnerCookie);

    const ours = (await as(receptionCookie).get('/payments?limit=100').expect(200))
      .body as PaymentList;
    const theirs = (await as(otherOwnerCookie).get('/payments?limit=100').expect(200))
      .body as PaymentList;

    const ourPlanNames = new Set(ours.items.map((payment) => payment.planName));
    expect(ourPlanNames).toContain(monthly.name);
    expect(ourPlanNames).not.toContain(otherGymPlan.name);
    expect(ours.items.map((payment) => payment.id)).not.toContain(foreignPaid.payment.id);
    expect(new Set(theirs.items.map((payment) => payment.planName))).toEqual(
      new Set([otherGymPlan.name]),
    );
  });

  it('answers the same for a payment that does not exist', async () => {
    const response = await storno(MISSING_ID).expect(404);

    expect(response.body.code).toBe('PAYMENT_NOT_FOUND');
  });
});
