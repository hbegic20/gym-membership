import { randomUUID } from 'node:crypto';
import {
  auditLog,
  checkins,
  createDatabase,
  membershipHistory,
  memberships,
  type DatabaseConnection,
} from '@gym/db';
import type { EntryResult, Member, Plan } from '@gym/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { and, asc, eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { DEVICE_COOKIE } from '../src/auth/device-token';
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
let trainerCookie: string;
let memberCookie: string;
let otherOwnerCookie: string;
let desk: string;
let deskId: string;
let tenVisits: Plan;
let sequence = 0;

const server = () => app.getHttpServer();
const key = () => randomUUID();
const REASON = 'Card left at home';

const as = (cookie: string) => ({
  post: (path: string, body?: object) =>
    request(server())
      .post(`/api/v1${path}`)
      .set('Cookie', cookie)
      .set('Origin', APP_URL)
      .send(body),
});

function override(checkinId: string, cookie = receptionCookie, idempotencyKey = key()) {
  return as(cookie).post(`/checkins/${checkinId}/override`, { reason: REASON, idempotencyKey });
}

async function overridden(checkinId: string, cookie = receptionCookie, idempotencyKey = key()) {
  return (await override(checkinId, cookie, idempotencyKey).expect(200)).body as EntryResult;
}

async function scanned(code: string) {
  return (await as(desk).post('/checkins/scan', { code, idempotencyKey: key() }).expect(200))
    .body as EntryResult;
}

async function pairDesk(cookie: string): Promise<{ cookie: string; id: string }> {
  const response = await as(cookie)
    .post('/devices', { name: 'Front desk', kind: 'reception_pc' })
    .expect(201);
  const cookies = response.headers['set-cookie'] as unknown as string[];
  const device = cookies.find((value) => value.startsWith(`${DEVICE_COOKIE}=`));
  return { cookie: device?.split(';')[0] ?? '', id: (response.body as { id: string }).id };
}

async function memberWithCard(plan: Plan | null = tenVisits) {
  const member = (await as(receptionCookie).post('/members', { name: 'Alex Morgan' }).expect(201))
    .body as Member;
  if (plan) {
    await as(receptionCookie)
      .post('/payments', {
        memberId: member.id,
        planId: plan.id,
        amountFeninga: plan.priceFeninga,
        method: 'cash',
        idempotencyKey: key(),
      })
      .expect(201);
  }
  sequence += 1;
  const card = `CARD-${sequence.toString().padStart(5, '0')}`;
  await as(receptionCookie)
    .post(`/members/${member.id}/credentials`, { type: 'card', code: card })
    .expect(201);
  return { member, card };
}

async function deniedEntry(plan: Plan | null = tenVisits) {
  const { member, card } = await memberWithCard(plan);
  if (plan) {
    await owner.db
      .update(memberships)
      .set({ frozenUntil: '2099-01-01' })
      .where(eq(memberships.memberId, member.id));
  }
  const entry = await scanned(card);
  if (entry.decision.result !== 'denied' || !entry.checkin) {
    throw new Error('The scan was expected to be denied and stored.');
  }
  return { member, card, denied: entry.checkin };
}

async function checkinsOf(memberId: string) {
  return owner.db
    .select()
    .from(checkins)
    .where(eq(checkins.memberId, memberId))
    .orderBy(asc(checkins.createdAt), asc(checkins.id));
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
  trainerCookie = (await signInAs(server(), inbox, gym, 'trainer')).cookie;
  memberCookie = (await signInAs(server(), inbox, gym, 'member')).cookie;
  otherOwnerCookie = (await signInAs(server(), inbox, otherGym, 'owner')).cookie;
  const paired = await pairDesk(ownerCookie);
  desk = paired.cookie;
  deskId = paired.id;
  sequence += 1;
  tenVisits = (
    await as(ownerCookie)
      .post('/plans', {
        name: `Plan ${sequence}`,
        priceFeninga: 4000,
        type: 'visits',
        length: 10,
        validDays: 60,
      })
      .expect(201)
  ).body as Plan;
});

afterAll(async () => {
  await app.close();
  await owner.close();
});

describe('letting a denied member in', () => {
  it('admits a frozen member with a visit, by the staff member, where the scan happened', async () => {
    const { member, denied } = await deniedEntry();

    const result = await overridden(denied.id);

    expect(result.decision).toEqual({ result: 'ok', reason: 'staff_override' });
    expect(result.checkin).toMatchObject({
      memberId: member.id,
      method: 'card',
      result: 'ok',
      reason: 'staff_override',
      visitsLeftAfter: 9,
      overrideOf: denied.id,
      deviceId: deskId,
      staffId: receptionId,
    });
    expect(result.membership).toMatchObject({ visitsLeft: 9 });
    const rows = await checkinsOf(member.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: denied.id, result: 'denied', overrideOf: null });
    expect(rows[1]).toMatchObject({ overrideReason: REASON, credentialId: rows[0]?.credentialId });
    const audit = await owner.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'checkin'), eq(auditLog.entityId, result.checkin?.id ?? '')));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorId: receptionId, actorDeviceId: null });
    expect(audit[0]?.after).toMatchObject({ overrideReason: REASON });
    const [pack] = await owner.db
      .select()
      .from(memberships)
      .where(eq(memberships.memberId, member.id));
    const history = await owner.db
      .select()
      .from(membershipHistory)
      .where(
        and(
          eq(membershipHistory.membershipId, pack?.id ?? ''),
          eq(membershipHistory.change, 'visit_used'),
        ),
      );
    expect(history).toEqual([
      expect.objectContaining({ changedBy: receptionId, changedByDeviceId: null }),
    ]);
  });

  it('admits a member with nothing paid without using a visit', async () => {
    const { member, denied } = await deniedEntry(null);

    const result = await overridden(denied.id, ownerCookie);

    expect(result.checkin).toMatchObject({ visitsLeftAfter: null, overrideOf: denied.id });
    expect(result.member?.status).toBe('pending');
    expect(await checkinsOf(member.id)).toHaveLength(2);
  });

  it('works from the desk PC, which sends the device cookie with the staff session', async () => {
    const { denied } = await deniedEntry();

    const result = await overridden(denied.id, `${desk}; ${receptionCookie}`);

    expect(result.checkin).toMatchObject({ staffId: receptionId, deviceId: deskId });
  });
});

describe('what cannot be let in', () => {
  it('refuses a check-in that was not denied', async () => {
    const { card } = await memberWithCard();
    const admitted = await scanned(card);

    const response = await override(admitted.checkin?.id ?? '').expect(409);

    expect(response.body.code).toBe('CHECKIN_NOT_OVERRIDABLE');
  });

  it('refuses a denial from an earlier day', async () => {
    const { member, denied } = await deniedEntry();
    const [stored] = await checkinsOf(member.id);
    const [yesterday] = await owner.db
      .insert(checkins)
      .values({
        orgId: gym.id,
        memberId: member.id,
        credentialId: stored?.credentialId,
        deviceId: deskId,
        method: 'card',
        result: 'denied',
        reason: 'membership_frozen',
        idempotencyKey: key(),
        at: new Date(Date.now() - 36 * 60 * 60 * 1000),
      })
      .returning();

    const response = await override(yesterday?.id ?? '').expect(409);

    expect(response.body.code).toBe('CHECKIN_NOT_OVERRIDABLE');
    await override(denied.id).expect(200);
  });

  it('refuses a second override of the same denial, also when two arrive at once', async () => {
    const { member, denied } = await deniedEntry();

    const responses = await Promise.all([override(denied.id), override(denied.id)]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(responses.find((response) => response.status === 409)?.body.code).toBe(
      'CHECKIN_ALREADY_OVERRIDDEN',
    );
    expect(await checkinsOf(member.id)).toHaveLength(2);
  });

  it('answers repeat for a member let in within 2 minutes, and stores nothing', async () => {
    const { member, card } = await memberWithCard();
    await scanned(card);
    const [admitted] = await checkinsOf(member.id);
    const [denied] = await owner.db
      .insert(checkins)
      .values({
        orgId: gym.id,
        memberId: member.id,
        credentialId: admitted?.credentialId,
        deviceId: deskId,
        method: 'card',
        result: 'denied',
        reason: 'code_blocked',
        idempotencyKey: key(),
      })
      .returning();

    const result = await overridden(denied?.id ?? '');

    expect(result).toMatchObject({ decision: { result: 'repeat' }, checkin: null });
    expect(result.repeatOf?.id).toBe(admitted?.id);
    expect(await checkinsOf(member.id)).toHaveLength(2);
  });

  it('answers a retry with the first override and stores one entry', async () => {
    const { member, denied } = await deniedEntry();
    const idempotencyKey = key();

    const first = await overridden(denied.id, receptionCookie, idempotencyKey);
    const again = await overridden(denied.id, receptionCookie, idempotencyKey);

    expect(again.checkin?.id).toBe(first.checkin?.id);
    expect(await checkinsOf(member.id)).toHaveLength(2);
  });

  it('refuses a short reason', async () => {
    const { denied } = await deniedEntry();

    const response = await as(receptionCookie)
      .post(`/checkins/${denied.id}/override`, { reason: ' a ', idempotencyKey: key() })
      .expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });
});

describe('who may let someone in', () => {
  it('refuses trainers, members, devices and signed-out visitors', async () => {
    const { member, denied } = await deniedEntry();

    for (const cookie of [trainerCookie, memberCookie]) {
      expect((await override(denied.id, cookie).expect(403)).body.code).toBe('FORBIDDEN');
    }
    await override(denied.id, desk).expect(401);
    await request(server())
      .post(`/api/v1/checkins/${denied.id}/override`)
      .send({ reason: REASON, idempotencyKey: key() })
      .expect(401);
    expect(await checkinsOf(member.id)).toHaveLength(1);
  });
});

describe('org isolation', () => {
  it('never lets another gym override a check-in, and answers as if it did not exist', async () => {
    const { member, denied } = await deniedEntry();

    const response = await override(denied.id, otherOwnerCookie).expect(404);

    expect(response.body.code).toBe('CHECKIN_NOT_FOUND');
    expect(await checkinsOf(member.id)).toHaveLength(1);
    expect(
      (await override('019b1a2c-3d4e-7f00-8a00-0000000000ff', otherOwnerCookie).expect(404)).body
        .code,
    ).toBe('CHECKIN_NOT_FOUND');
  });
});
