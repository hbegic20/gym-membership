import { randomUUID } from 'node:crypto';
import {
  auditLog,
  checkins,
  createDatabase,
  credentials,
  membershipHistory,
  members,
  memberships,
  type DatabaseConnection,
} from '@gym/db';
import {
  addDays,
  base32Decode,
  buildQrPayload,
  calendarToday,
  totpAt,
  totpStep,
  type Credential,
  type EntryResult,
  type Member,
  type MemberQrSecret,
  type Plan,
} from '@gym/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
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
let otherOwnerCookie: string;
let desk: string;
let tablet: string;
let screen: string;
let otherDesk: string;
let monthly: Plan;
let tenVisits: Plan;
let sequence = 0;

const server = () => app.getHttpServer();
const key = () => randomUUID();

const as = (cookie: string) => ({
  get: (path: string) => request(server()).get(`/api/v1${path}`).set('Cookie', cookie),
  post: (path: string, body?: object) =>
    request(server())
      .post(`/api/v1${path}`)
      .set('Cookie', cookie)
      .set('Origin', APP_URL)
      .send(body),
});

function scan(device: string, code: string, idempotencyKey = key()) {
  return as(device).post('/checkins/scan', { code, idempotencyKey });
}

async function scanned(device: string, code: string, idempotencyKey = key()) {
  return (await scan(device, code, idempotencyKey).expect(200)).body as EntryResult;
}

async function pairDevice(cookie: string, kind: string): Promise<string> {
  const response = await as(cookie)
    .post('/devices', { name: `Device ${kind}`, kind })
    .expect(201);
  const cookies = response.headers['set-cookie'] as unknown as string[];
  const device = cookies.find((value) => value.startsWith(`${DEVICE_COOKIE}=`));
  return device?.split(';')[0] ?? '';
}

async function createPlan(cookie: string, body: object): Promise<Plan> {
  sequence += 1;
  return (
    await as(cookie)
      .post('/plans', { ...body, name: `Plan ${sequence}` })
      .expect(201)
  ).body as Plan;
}

async function createMember(cookie = receptionCookie): Promise<Member> {
  return (await as(cookie).post('/members', { name: 'Alex Morgan' }).expect(201)).body as Member;
}

async function pay(member: Member, plan: Plan, cookie = receptionCookie): Promise<void> {
  await as(cookie)
    .post('/payments', {
      memberId: member.id,
      planId: plan.id,
      amountFeninga: plan.priceFeninga,
      method: 'cash',
      idempotencyKey: key(),
    })
    .expect(201);
}

async function issueCard(member: Member, cookie = receptionCookie): Promise<string> {
  sequence += 1;
  const code = `CARD-${sequence.toString().padStart(5, '0')}`;
  await as(cookie).post(`/members/${member.id}/credentials`, { type: 'card', code }).expect(201);
  return code;
}

async function memberWithCard(plan: Plan | null = monthly) {
  const member = await createMember();
  if (plan) {
    await pay(member, plan);
  }
  return { member, card: await issueCard(member) };
}

async function shiftPacks(memberId: string, days: number): Promise<void> {
  await owner.db
    .update(memberships)
    .set({
      startsOn: sql`${memberships.startsOn} - ${days}::int`,
      endsOn: sql`${memberships.endsOn} - ${days}::int`,
    })
    .where(eq(memberships.memberId, memberId));
}

async function setPack(memberId: string, values: Partial<typeof memberships.$inferInsert>) {
  await owner.db.update(memberships).set(values).where(eq(memberships.memberId, memberId));
}

async function checkinsOf(memberId: string) {
  return owner.db
    .select()
    .from(checkins)
    .where(eq(checkins.memberId, memberId))
    .orderBy(asc(checkins.createdAt), asc(checkins.id));
}

async function packsOf(memberId: string) {
  return owner.db
    .select()
    .from(memberships)
    .where(eq(memberships.memberId, memberId))
    .orderBy(asc(memberships.createdAt), asc(memberships.id));
}

async function qrOf(member: Member) {
  const signedIn = await signInAs(server(), inbox, gym, 'member');
  await owner.db.update(members).set({ userId: signedIn.id }).where(eq(members.id, member.id));
  const secret = (await as(signedIn.cookie).get('/me/qr-secret').expect(200))
    .body as MemberQrSecret;
  return async (stepsAgo = 0) =>
    buildQrPayload(
      secret.handle,
      await totpAt(base32Decode(secret.secret), totpStep(Date.now()) - stepsAgo),
    );
}

beforeAll(async () => {
  app = await startApp(testConfig(), inbox);
  owner = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 2 });
  gym = await createTestGym();
  otherGym = await createTestGym('Other Gym');
  ownerCookie = (await signInAs(server(), inbox, gym, 'owner')).cookie;
  receptionCookie = (await signInAs(server(), inbox, gym, 'reception')).cookie;
  otherOwnerCookie = (await signInAs(server(), inbox, otherGym, 'owner')).cookie;
  desk = await pairDevice(ownerCookie, 'reception_pc');
  tablet = await pairDevice(ownerCookie, 'tablet');
  screen = await pairDevice(ownerCookie, 'entrance_screen');
  otherDesk = await pairDevice(otherOwnerCookie, 'reception_pc');
  monthly = await createPlan(ownerCookie, { priceFeninga: 5000, type: 'days', length: 30 });
  tenVisits = await createPlan(ownerCookie, {
    priceFeninga: 4000,
    type: 'visits',
    length: 10,
    validDays: 60,
  });
});

afterAll(async () => {
  await app.close();
  await owner.close();
});

describe('the answer for each situation', () => {
  it.each([
    ['an active member', 0, 'ok', 'active'],
    ['fewer than 7 days left', 25, 'warn', 'expiring_soon'],
    ['within the grace days', 31, 'warn', 'in_grace_period'],
    ['past the grace days', 40, 'denied', 'membership_expired'],
  ] as const)('%s', async (_name, daysAgo, result, reason) => {
    const { member, card } = await memberWithCard();
    await shiftPacks(member.id, daysAgo);

    const entry = await scanned(desk, card);

    expect(entry.decision).toMatchObject({ result, reason });
    expect(entry.member).toMatchObject({ id: member.id, name: 'Alex Morgan' });
    expect(entry.checkin).toMatchObject({ result, reason, method: 'card' });
    expect(await checkinsOf(member.id)).toHaveLength(1);
  });

  it('turns away a frozen member', async () => {
    const { member, card } = await memberWithCard();
    await owner.db
      .update(memberships)
      .set({ frozenUntil: sql`current_date + 5` })
      .where(eq(memberships.memberId, member.id));

    const entry = await scanned(desk, card);

    expect(entry.decision).toMatchObject({ result: 'denied', reason: 'membership_frozen' });
  });

  it('sends a member without a paid pack to the desk', async () => {
    const { card } = await memberWithCard(null);

    const entry = await scanned(desk, card);

    expect(entry.decision).toEqual({ result: 'denied', reason: 'member_pending' });
    expect(entry.membership).toBeNull();
  });

  it('uses a visit from a visits pack, with history and audit by the device', async () => {
    const { member, card } = await memberWithCard(tenVisits);

    const entry = await scanned(desk, card);

    expect(entry.decision).toMatchObject({ result: 'ok', reason: 'active' });
    expect(entry.checkin).toMatchObject({ visitsLeftAfter: 9, deviceId: expect.any(String) });
    expect(entry.membership).toMatchObject({ planName: tenVisits.name, visitsLeft: 9 });
    const [pack] = await packsOf(member.id);
    expect(pack?.visitsLeft).toBe(9);
    const history = await owner.db
      .select()
      .from(membershipHistory)
      .where(
        and(
          eq(membershipHistory.membershipId, pack?.id ?? ''),
          eq(membershipHistory.change, 'visit_used'),
        ),
      );
    expect(history).toHaveLength(1);
    expect(history[0]?.changedByDeviceId).toBe(entry.checkin?.deviceId);
    const audit = await owner.db
      .select()
      .from(auditLog)
      .where(inArray(auditLog.entityId, [entry.checkin?.id ?? '', pack?.id ?? '']));
    expect(audit.map((row) => [row.entity, row.action, row.actorId, row.actorDeviceId])).toEqual(
      expect.arrayContaining([
        ['checkin', 'create', null, entry.checkin?.deviceId],
        ['membership', 'update', null, entry.checkin?.deviceId],
      ]),
    );
  });

  it('warns about few visits left', async () => {
    const { member, card } = await memberWithCard(tenVisits);
    await setPack(member.id, { visitsLeft: 3 });

    const entry = await scanned(desk, card);

    expect(entry.decision).toMatchObject({ result: 'warn', reason: 'few_visits_left' });
    expect(entry.checkin?.visitsLeftAfter).toBe(2);
  });

  it('turns away a used-up pack and marks the member unpaid after the last visit', async () => {
    const { member, card } = await memberWithCard(tenVisits);
    await setPack(member.id, { visitsLeft: 1 });

    const last = await scanned(desk, card);
    const after = (await as(receptionCookie).get(`/members/${member.id}`).expect(200))
      .body as Member;

    expect(last.checkin?.visitsLeftAfter).toBe(0);
    expect(last.member?.status).toBe('unpaid');
    expect(after.status).toBe('unpaid');
  });

  it('uses the last visit of an old pack that ends first and keeps the member active on the new one', async () => {
    const { member, card } = await memberWithCard(tenVisits);
    await setPack(member.id, { visitsLeft: 1, endsOn: addDays(calendarToday(), 10) });
    await pay(member, monthly);

    const entry = await scanned(desk, card);

    expect(entry.decision).toMatchObject({ result: 'ok', reason: 'active' });
    expect(entry.checkin?.visitsLeftAfter).toBe(0);
    expect(entry.member?.status).toBe('active');
    expect(entry.membership).toMatchObject({ planName: tenVisits.name, visitsLeft: 0 });
  });

  it('keeps a member active when a newer, shorter pack runs out while the old one has visits', async () => {
    const shortPack = await createPlan(ownerCookie, {
      priceFeninga: 3000,
      type: 'visits',
      length: 8,
      validDays: 30,
    });
    const { member, card } = await memberWithCard(tenVisits);
    await setPack(member.id, { visitsLeft: 2 });
    await pay(member, shortPack);
    const [, newer] = await packsOf(member.id);
    await owner.db
      .update(memberships)
      .set({ visitsLeft: 1 })
      .where(eq(memberships.id, newer?.id ?? ''));

    const entry = await scanned(desk, card);
    const after = (await as(receptionCookie).get(`/members/${member.id}`).expect(200))
      .body as Member;

    expect(entry.checkin?.visitsLeftAfter).toBe(0);
    expect(entry.membership).toMatchObject({ planName: shortPack.name, visitsLeft: 0 });
    expect(entry.member?.status).toBe('active');
    expect(after.status).toBe('active');
  });

  it('starts the next paid pack today when the current one is used up', async () => {
    const member = await createMember();
    await pay(member, tenVisits);
    await pay(member, tenVisits);
    const card = await issueCard(member);
    const [first, second] = await packsOf(member.id);
    await owner.db
      .update(memberships)
      .set({ visitsLeft: 0 })
      .where(eq(memberships.id, first?.id ?? ''));

    const entry = await scanned(desk, card);

    expect(entry.decision.result).toBe('ok');
    const [, moved] = await packsOf(member.id);
    expect(moved?.startsOn).toBe(first?.startsOn);
    expect((moved?.startsOn ?? '') < (second?.startsOn ?? '')).toBe(true);
    expect(moved?.visitsLeft).toBe(9);
    const corrected = await owner.db
      .select()
      .from(membershipHistory)
      .where(
        and(
          eq(membershipHistory.membershipId, moved?.id ?? ''),
          eq(membershipHistory.change, 'corrected'),
        ),
      );
    expect(corrected).toHaveLength(1);
  });

  it('stores a blocked card as denied', async () => {
    const { member, card } = await memberWithCard();
    const { items } = (
      await as(receptionCookie).get(`/members/${member.id}/credentials`).expect(200)
    ).body as { items: Credential[] };
    await as(receptionCookie)
      .post(`/credentials/${items[0]?.id}/block`, { reason: 'Lost card' })
      .expect(200);

    const entry = await scanned(desk, card);

    expect(entry.decision).toEqual({ result: 'denied', reason: 'code_blocked' });
    expect(await checkinsOf(member.id)).toHaveLength(1);
  });

  it('admits the rotating QR from the app and refuses a screenshot of an old one', async () => {
    const member = await createMember();
    await pay(member, monthly);
    const qrCode = await qrOf(member);

    const old = await scanned(desk, await qrCode(6));
    const now = await scanned(tablet, await qrCode());

    expect(old.decision).toEqual({ result: 'denied', reason: 'code_expired' });
    expect(now.decision).toMatchObject({ result: 'ok', reason: 'active' });
    expect(now.checkin?.method).toBe('qr');
  });

  it.each(['CARD-NOPE-404', 'Q123', 'Q1234567890112345678', 'not a code!'])(
    'answers %j as unknown and stores nothing',
    async (code) => {
      const before = await owner.db.select({ count: sql<number>`count(*)::int` }).from(checkins);

      const entry = await scanned(desk, code);

      expect(entry).toEqual({
        decision: { result: 'denied', reason: null },
        checkin: null,
        repeatOf: null,
        member: null,
        membership: null,
      });
      const after = await owner.db.select({ count: sql<number>`count(*)::int` }).from(checkins);
      expect(after).toEqual(before);
    },
  );
});

describe('repeats and retries', () => {
  it('answers a second scan of the same member within 2 minutes as a repeat, by card or QR', async () => {
    const { member, card } = await memberWithCard(tenVisits);
    const qrCode = await qrOf(member);

    const first = await scanned(desk, card);
    const byQr = await scanned(tablet, await qrCode());

    expect(byQr.decision).toEqual({ result: 'repeat', reason: null });
    expect(byQr.checkin).toBeNull();
    expect(byQr.repeatOf?.id).toBe(first.checkin?.id);
    expect(await checkinsOf(member.id)).toHaveLength(1);
    expect((await packsOf(member.id))[0]?.visitsLeft).toBe(9);
  });

  it('lets only one of two desks scanning the same member at once use the last visit', async () => {
    const { member, card } = await memberWithCard(tenVisits);
    await setPack(member.id, { visitsLeft: 1 });

    const entries = await Promise.all([scanned(desk, card), scanned(tablet, card)]);

    expect(entries.map((entry) => entry.decision.result).sort()).toEqual(['repeat', 'warn']);
    expect(await checkinsOf(member.id)).toHaveLength(1);
    expect((await packsOf(member.id))[0]?.visitsLeft).toBe(0);
  });

  it('returns the first answer for a retried idempotency key and stores one entry', async () => {
    const { member, card } = await memberWithCard(tenVisits);
    const idempotencyKey = key();

    const [first, retry] = await Promise.all([
      scanned(desk, card, idempotencyKey),
      scanned(desk, card, idempotencyKey),
    ]);
    const later = await scanned(desk, card, idempotencyKey);

    expect(retry.checkin?.id).toBe(first.checkin?.id);
    expect(later.checkin?.id).toBe(first.checkin?.id);
    expect(later.decision).toEqual({ result: 'ok', reason: 'active' });
    expect(await checkinsOf(member.id)).toHaveLength(1);
    expect((await packsOf(member.id))[0]?.visitsLeft).toBe(9);
  });

  it('refuses an idempotency key that was used for another member', async () => {
    const first = await memberWithCard();
    const second = await memberWithCard();
    const idempotencyKey = key();
    await scanned(desk, first.card, idempotencyKey);

    const response = await scan(desk, second.card, idempotencyKey).expect(409);

    expect(response.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await checkinsOf(second.member.id)).toHaveLength(0);
  });

  it.each([
    { code: 'CARD-1' },
    { code: 'CARD-1', idempotencyKey: 'short' },
    { idempotencyKey: key() },
  ])('refuses the body %o', async (body) => {
    const response = await as(desk).post('/checkins/scan', body).expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });
});

describe('blocking while a scan waits', () => {
  it('denies a card that was blocked while the scan waited for the member lock', async () => {
    const { member, card } = await memberWithCard(tenVisits);
    let release: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const blocking = owner.db.transaction(async (tx) => {
      await tx.select().from(members).where(eq(members.id, member.id)).for('update');
      locked();
      await holding;
      const [staff] = await tx
        .execute<{ id: string }>(
          sql`select id from users where org_id = ${gym.id} and role = 'reception' limit 1`,
        )
        .then((result) => result.rows);
      await tx
        .update(credentials)
        .set({ blockedAt: sql`now()`, blockedBy: staff?.id, blockReason: 'Lost card' })
        .where(eq(credentials.memberId, member.id));
    });
    await lockTaken;

    const scanning = scanned(desk, card);
    await new Promise((resolve) => setTimeout(resolve, 200));
    release();
    await blocking;
    const entry = await scanning;

    expect(entry.decision).toEqual({ result: 'denied', reason: 'code_blocked' });
    expect((await packsOf(member.id))[0]?.visitsLeft).toBe(10);
  });

  it('answers QR_UNREADABLE for a QR whose secret cannot be decrypted, and stores nothing', async () => {
    const member = await createMember();
    await pay(member, monthly);
    const qrCode = await qrOf(member);
    await owner.db
      .update(credentials)
      .set({ qrSecret: 'v2.AAAAAAAAAAAAAAAA.AAAA.AAAAAAAAAAAAAAAAAAAAAA' })
      .where(eq(credentials.memberId, member.id));

    const response = await scan(desk, await qrCode()).expect(409);

    expect(response.body.code).toBe('QR_UNREADABLE');
    expect(await checkinsOf(member.id)).toHaveLength(0);
  });
});

describe('guessing codes', () => {
  it('stops a device after 20 unknown codes in 10 minutes, also for real cards', async () => {
    const guesser = await pairDevice(ownerCookie, 'tablet');
    const { card } = await memberWithCard();
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await scanned(guesser, `GUESS-${attempt.toString().padStart(4, '0')}`);
    }

    expect((await scan(guesser, 'GUESS-9999').expect(429)).body.code).toBe('RATE_LIMITED');
    await scan(guesser, card).expect(429);
    await scan(desk, card).expect(200);
  });
});

describe('who may scan', () => {
  it('refuses an entrance screen', async () => {
    const { card } = await memberWithCard();

    expect((await scan(screen, card).expect(403)).body.code).toBe('FORBIDDEN');
  });

  it('refuses staff and member sessions and requests without a device', async () => {
    const { card } = await memberWithCard();

    for (const cookie of [ownerCookie, receptionCookie]) {
      expect((await scan(cookie, card).expect(401)).body.code).toBe('DEVICE_NOT_PAIRED');
    }
    await request(server())
      .post('/api/v1/checkins/scan')
      .send({ code: card, idempotencyKey: key() })
      .expect(401);
  });
});

describe('org isolation', () => {
  it('never finds another gym card or QR, and stores nothing in either gym', async () => {
    const { member, card } = await memberWithCard();
    const qrCode = await qrOf(member);

    const byCard = await scanned(otherDesk, card);
    const byQr = await scanned(otherDesk, await qrCode());

    for (const entry of [byCard, byQr]) {
      expect(entry).toMatchObject({ decision: { result: 'denied', reason: null }, member: null });
    }
    expect(await checkinsOf(member.id)).toHaveLength(0);
    const theirs = await owner.db
      .select({ count: sql<number>`count(*)::int` })
      .from(checkins)
      .where(eq(checkins.orgId, otherGym.id));
    expect(theirs[0]?.count).toBe(0);
  });

  it('lets two gyms use the same idempotency key', async () => {
    const here = await memberWithCard();
    const theirs = await createMember(otherOwnerCookie);
    await pay(
      theirs,
      await createPlan(otherOwnerCookie, { priceFeninga: 5000, type: 'days', length: 30 }),
      otherOwnerCookie,
    );
    const theirCard = await issueCard(theirs, otherOwnerCookie);
    const idempotencyKey = key();

    const first = await scanned(desk, here.card, idempotencyKey);
    const second = await scanned(otherDesk, theirCard, idempotencyKey);

    expect(first.checkin?.id).not.toBe(second.checkin?.id);
    expect(await checkinsOf(here.member.id)).toHaveLength(1);
    expect(await checkinsOf(theirs.id)).toHaveLength(1);
  });

  it('keeps the same card code in two gyms apart', async () => {
    const { member, card } = await memberWithCard();
    const theirs = await createMember(otherOwnerCookie);
    await as(otherOwnerCookie)
      .post(`/members/${theirs.id}/credentials`, { type: 'card', code: card })
      .expect(201);

    const here = await scanned(desk, card);
    const there = await scanned(otherDesk, card);

    expect(here.member?.id).toBe(member.id);
    expect(there.member?.id).toBe(theirs.id);
  });
});

describe('speed', () => {
  it('answers a scan quickly', async () => {
    const { card } = await memberWithCard(tenVisits);
    await scanned(desk, card);
    const { card: next } = await memberWithCard(tenVisits);

    const started = performance.now();
    await scanned(desk, next);
    const took = performance.now() - started;

    if (took > 300) {
      console.warn(`A scan took ${Math.round(took)} ms, over the 300 ms target.`);
    }
    expect(took).toBeLessThan(2000);
  });
});
