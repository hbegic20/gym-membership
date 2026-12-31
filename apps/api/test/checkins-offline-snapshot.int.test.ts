import { randomUUID } from 'node:crypto';
import {
  createDatabase,
  credentials,
  members,
  memberships,
  type DatabaseConnection,
} from '@gym/db';
import {
  addDays,
  calendarToday,
  offlineCodeHash,
  type Credential,
  type Member,
  type OfflineSnapshot,
  type Plan,
} from '@gym/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { and, eq } from 'drizzle-orm';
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
let screen: string;
let tablet: string;
let otherDesk: string;
let monthly: Plan;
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

async function snapshotFor(device: string): Promise<OfflineSnapshot> {
  return (await as(device).get('/checkins/offline-snapshot').expect(200)).body as OfflineSnapshot;
}

async function pairDevice(cookie: string, kind: string): Promise<string> {
  const response = await as(cookie)
    .post('/devices', { name: `Device ${kind}`, kind })
    .expect(201);
  const cookies = response.headers['set-cookie'] as unknown as string[];
  return cookies.find((value) => value.startsWith(`${DEVICE_COOKIE}=`))?.split(';')[0] ?? '';
}

async function createMember(cookie = receptionCookie): Promise<Member> {
  sequence += 1;
  return (
    await as(cookie)
      .post('/members', { name: `Member ${sequence}` })
      .expect(201)
  ).body as Member;
}

async function pay(member: Member, cookie = receptionCookie): Promise<void> {
  await as(cookie)
    .post('/payments', {
      memberId: member.id,
      planId: monthly.id,
      amountFeninga: monthly.priceFeninga,
      method: 'cash',
      idempotencyKey: key(),
    })
    .expect(201);
}

async function issueCard(member: Member, cookie = receptionCookie): Promise<Credential> {
  sequence += 1;
  const code = `CARD-${sequence.toString().padStart(5, '0')}`;
  return (
    await as(cookie).post(`/members/${member.id}/credentials`, { type: 'card', code }).expect(201)
  ).body as Credential;
}

async function issueQr(member: Member): Promise<string> {
  await as(receptionCookie)
    .post(`/members/${member.id}/qr/reissue`, { reason: 'New phone' })
    .expect(201);
  const [qr] = await owner.db
    .select({ handle: credentials.qrHandle })
    .from(credentials)
    .where(and(eq(credentials.memberId, member.id), eq(credentials.type, 'qr')));
  return qr?.handle ?? '';
}

function entryOf(snapshot: OfflineSnapshot, memberId: string) {
  return snapshot.entries.find((entry) => entry.memberId === memberId);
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
  screen = await pairDevice(ownerCookie, 'entrance_screen');
  tablet = await pairDevice(ownerCookie, 'tablet');
  otherDesk = await pairDevice(otherOwnerCookie, 'reception_pc');
  monthly = (
    await as(ownerCookie)
      .post('/plans', { name: 'Monthly', priceFeninga: 5000, type: 'days', length: 30 })
      .expect(201)
  ).body as Plan;
});

afterAll(async () => {
  await app.close();
  await owner.close();
});

describe('the offline snapshot', () => {
  it('answers what a scan would answer now, for each member, with hashed codes only', async () => {
    const paid = await createMember();
    await pay(paid);
    const card = await issueCard(paid);
    const handle = await issueQr(paid);
    const unpaid = await createMember();
    const unpaidCard = await issueCard(unpaid);

    const response = await as(desk).get('/checkins/offline-snapshot').expect(200);
    const snapshot = response.body as OfflineSnapshot;

    expect(snapshot).toMatchObject({ gymId: gym.id, validOn: calendarToday() });
    expect(entryOf(snapshot, paid.id)).toEqual({
      memberId: paid.id,
      memberNumber: paid.memberNumber,
      name: paid.name,
      photoUrl: null,
      codeHashes: [await offlineCodeHash(gym.id, { kind: 'static', code: card.code ?? '' })],
      qrHandleHash: await offlineCodeHash(gym.id, { kind: 'qr', handle }),
      decision: {
        result: 'ok',
        reason: 'active',
        daysLeft: 29,
        endsOn: addDays(calendarToday(), 29),
      },
      membership: {
        planName: 'Monthly',
        planType: 'days',
        endsOn: addDays(calendarToday(), 29),
        visitsLeft: null,
      },
    });
    expect(entryOf(snapshot, unpaid.id)).toMatchObject({
      decision: { result: 'denied', reason: 'member_pending' },
      membership: null,
      qrHandleHash: null,
    });
    expect(response.text).not.toContain(card.code);
    expect(response.text).not.toContain(unpaidCard.code);
    expect(response.text).not.toContain(handle);
  });

  it('leaves out blocked cards and members who have nothing to scan', async () => {
    const blocked = await createMember();
    const card = await issueCard(blocked);
    await as(receptionCookie).post(`/credentials/${card.id}/block`, { reason: 'Lost' }).expect(200);
    const noCard = await createMember();

    const snapshot = await snapshotFor(desk);

    expect(entryOf(snapshot, blocked.id)).toBeUndefined();
    expect(entryOf(snapshot, noCard.id)).toBeUndefined();
  });

  it('answers for a frozen member as a scan would', async () => {
    const frozen = await createMember();
    await pay(frozen);
    await issueCard(frozen);
    await owner.db
      .update(memberships)
      .set({ frozenUntil: addDays(calendarToday(), 10) })
      .where(eq(memberships.memberId, frozen.id));

    const snapshot = await snapshotFor(desk);

    expect(entryOf(snapshot, frozen.id)?.decision).toEqual({
      result: 'denied',
      reason: 'membership_frozen',
      frozenUntil: addDays(calendarToday(), 10),
    });
  });
});

describe('the pack it shows', () => {
  it('shows the paid pack a scan would start today, not the one that ran out', async () => {
    const lapsed = await createMember();
    await issueCard(lapsed);
    await owner.db.insert(memberships).values([
      {
        orgId: gym.id,
        memberId: lapsed.id,
        planId: monthly.id,
        startsOn: addDays(calendarToday(), -40),
        endsOn: addDays(calendarToday(), -10),
      },
      {
        orgId: gym.id,
        memberId: lapsed.id,
        planId: monthly.id,
        startsOn: addDays(calendarToday(), 5),
        endsOn: addDays(calendarToday(), 34),
      },
    ]);

    const entry = entryOf(await snapshotFor(desk), lapsed.id);

    expect(entry?.decision.result).toBe('ok');
    expect(entry?.membership).toMatchObject({ endsOn: addDays(calendarToday(), 29) });
  });
});

describe('visits left', () => {
  it('shows the visits left after the visit a scan would use, as the desk does online', async () => {
    const visits = (
      await as(ownerCookie)
        .post('/plans', {
          name: 'Ten visits',
          priceFeninga: 4000,
          type: 'visits',
          length: 10,
          validDays: 60,
        })
        .expect(201)
    ).body as Plan;
    const regular = await createMember();
    await as(receptionCookie)
      .post('/payments', {
        memberId: regular.id,
        planId: visits.id,
        amountFeninga: visits.priceFeninga,
        method: 'cash',
        idempotencyKey: key(),
      })
      .expect(201);
    await issueCard(regular);

    const entry = entryOf(await snapshotFor(desk), regular.id);

    expect(entry?.membership).toMatchObject({ planName: 'Ten visits', visitsLeft: 9 });
  });
});

describe('who may fetch the snapshot', () => {
  it('refuses tablets, entrance screens, staff sessions and requests without a device', async () => {
    for (const device of [screen, tablet]) {
      expect((await as(device).get('/checkins/offline-snapshot').expect(403)).body.code).toBe(
        'FORBIDDEN',
      );
    }
    for (const cookie of [ownerCookie, receptionCookie]) {
      expect((await as(cookie).get('/checkins/offline-snapshot').expect(401)).body.code).toBe(
        'DEVICE_NOT_PAIRED',
      );
    }
    await request(server()).get('/api/v1/checkins/offline-snapshot').expect(401);
  });
});

describe('org isolation', () => {
  it('holds only the gym’s own members', async () => {
    const here = await createMember();
    await issueCard(here);
    const there = await createMember(otherOwnerCookie);
    await issueCard(there, otherOwnerCookie);

    const fromOtherDesk = await snapshotFor(otherDesk);

    expect(fromOtherDesk.gymId).toBe(otherGym.id);
    expect(fromOtherDesk.entries.map((entry) => entry.memberId)).toEqual([there.id]);
    expect(entryOf(await snapshotFor(desk), there.id)).toBeUndefined();
  });
});

describe('speed', () => {
  it('builds the snapshot for 1000 members quickly', async () => {
    const big = await createTestGym('Big Gym');
    const bigOwner = (await signInAs(server(), inbox, big, 'owner')).cookie;
    const bigDesk = await pairDevice(bigOwner, 'reception_pc');
    const plan = (
      await as(bigOwner)
        .post('/plans', { name: 'Monthly', priceFeninga: 5000, type: 'days', length: 30 })
        .expect(201)
    ).body as Plan;
    const rows = Array.from({ length: 1000 }, (_, index) => ({
      id: randomUUID(),
      orgId: big.id,
      memberNumber: index + 1,
      name: `Member ${index + 1}`,
    }));
    await owner.db.insert(members).values(rows);
    await owner.db.insert(credentials).values(
      rows.map((row, index) => ({
        orgId: big.id,
        memberId: row.id,
        type: 'card' as const,
        code: `BIG-${(index + 1).toString().padStart(5, '0')}`,
      })),
    );
    await owner.db.insert(memberships).values(
      rows.map((row) => ({
        orgId: big.id,
        memberId: row.id,
        planId: plan.id,
        startsOn: addDays(calendarToday(), -10),
        endsOn: addDays(calendarToday(), 19),
      })),
    );

    await snapshotFor(bigDesk);

    const started = performance.now();
    const snapshot = await snapshotFor(bigDesk);
    const took = performance.now() - started;

    expect(snapshot.entries).toHaveLength(1000);
    expect(snapshot.entries.every((entry) => entry.decision.result === 'ok')).toBe(true);
    if (took > 500) {
      console.warn(
        `The snapshot for 1000 members took ${Math.round(took)} ms, over the 500 ms target.`,
      );
    }
    expect(took).toBeLessThan(3000);
  });
});
