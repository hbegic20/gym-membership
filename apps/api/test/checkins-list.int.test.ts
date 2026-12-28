import { randomUUID } from 'node:crypto';
import { checkins, createDatabase, type DatabaseConnection } from '@gym/db';
import type { CheckinList, CheckinReason, CheckinResult, Member } from '@gym/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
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
let trainerCookie: string;
let memberCookie: string;
let otherOwnerCookie: string;

const server = () => app.getHttpServer();

const as = (cookie: string) => ({
  get: (path: string) => request(server()).get(`/api/v1${path}`).set('Cookie', cookie),
  post: (path: string, body?: object) =>
    request(server())
      .post(`/api/v1${path}`)
      .set('Cookie', cookie)
      .set('Origin', APP_URL)
      .send(body),
});

async function list(query: string, cookie = receptionCookie): Promise<CheckinList> {
  return (await as(cookie).get(`/checkins?${query}`).expect(200)).body as CheckinList;
}

async function createMember(name: string, cookie = receptionCookie): Promise<Member> {
  return (await as(cookie).post('/members', { name }).expect(201)).body as Member;
}

async function entry(
  member: Member,
  at: Date,
  result: CheckinResult = 'ok',
  orgId = gym.id,
  staffId = receptionId,
) {
  const reason: CheckinReason = result === 'ok' ? 'active' : 'member_pending';
  const [row] = await owner.db
    .insert(checkins)
    .values({
      orgId,
      memberId: member.id,
      staffId,
      method: 'manual',
      result,
      reason,
      idempotencyKey: randomUUID(),
      at,
    })
    .returning();
  if (!row) {
    throw new Error('The check-in was not stored.');
  }
  return row;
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
});

afterAll(async () => {
  await app.close();
  await owner.close();
});

describe('listing check-ins', () => {
  it('lists newest first with the member name and number, and pages them', async () => {
    const alex = await createMember('Alex Morgan');
    const first = await entry(alex, new Date('2026-12-10T08:00:00Z'));
    const second = await entry(alex, new Date('2026-12-10T09:00:00Z'), 'denied');
    const third = await entry(alex, new Date('2026-12-10T10:00:00Z'));

    const page = await list(`memberId=${alex.id}&limit=2`);
    const rest = await list(`memberId=${alex.id}&limit=2&cursor=${page.nextCursor ?? ''}`);

    expect([...page.items, ...rest.items].map((item) => item.id)).toEqual([
      third.id,
      second.id,
      first.id,
    ]);
    expect(rest.nextCursor).toBeNull();
    expect(page.items[0]).toMatchObject({
      memberId: alex.id,
      result: 'ok',
      reason: 'active',
      staffId: receptionId,
      method: 'manual',
      at: '2026-12-10T10:00:00.000Z',
      member: { name: 'Alex Morgan', memberNumber: alex.memberNumber },
    });
  });

  it('keeps the order stable for entries at the same moment', async () => {
    const sam = await createMember('Sam Smith');
    const at = new Date('2026-12-11T08:00:00Z');
    const rows = [await entry(sam, at), await entry(sam, at), await entry(sam, at)];

    const page = await list(`memberId=${sam.id}&limit=1`);
    const next = await list(`memberId=${sam.id}&limit=1&cursor=${page.nextCursor ?? ''}`);
    const last = await list(`memberId=${sam.id}&limit=1&cursor=${next.nextCursor ?? ''}`);

    const ids = [...page.items, ...next.items, ...last.items].map((item) => item.id);
    expect(ids).toEqual(
      rows
        .map((row) => row.id)
        .sort()
        .reverse(),
    );
    expect(last.nextCursor).toBeNull();
  });

  it('filters by result', async () => {
    const jo = await createMember('Jo Lee');
    await entry(jo, new Date('2026-12-12T08:00:00Z'));
    const denied = await entry(jo, new Date('2026-12-12T09:00:00Z'), 'denied');

    const page = await list(`memberId=${jo.id}&result=denied`);

    expect(page.items.map((item) => item.id)).toEqual([denied.id]);
  });

  it('counts the day from midnight in Sarajevo, not UTC', async () => {
    const kim = await createMember('Kim Park');
    const lateOn20th = await entry(kim, new Date('2026-12-20T22:30:00Z'));
    const earlyOn21st = await entry(kim, new Date('2026-12-20T23:30:00Z'));
    const lateOn21st = await entry(kim, new Date('2026-12-21T22:59:59Z'));

    const on21st = await list(`memberId=${kim.id}&date=2026-12-21`);
    const on20th = await list(`memberId=${kim.id}&date=2026-12-20`);

    expect(on21st.items.map((item) => item.id)).toEqual([lateOn21st.id, earlyOn21st.id]);
    expect(on20th.items.map((item) => item.id)).toEqual([lateOn20th.id]);
  });

  it('refuses a cursor it did not make', async () => {
    const response = await as(receptionCookie).get('/checkins?cursor=not-a-cursor').expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });
});

describe('who may list check-ins', () => {
  it('lets the owner and reception in, and keeps trainers, members and visitors out', async () => {
    await list('limit=1', ownerCookie);
    await list('limit=1', receptionCookie);

    for (const cookie of [trainerCookie, memberCookie]) {
      expect((await as(cookie).get('/checkins').expect(403)).body.code).toBe('FORBIDDEN');
    }
    await request(server()).get('/api/v1/checkins').expect(401);
  });
});

describe('org isolation', () => {
  it('never lists another gym’s check-ins, also when asked for its member', async () => {
    const here = await createMember('Pat Here');
    await entry(here, new Date('2026-12-13T08:00:00Z'));
    const there = await createMember('Pat There', otherOwnerCookie);
    const otherStaffId = (await signInAs(server(), inbox, otherGym, 'reception')).id;
    const elsewhere = await entry(
      there,
      new Date('2026-12-13T09:00:00Z'),
      'ok',
      otherGym.id,
      otherStaffId,
    );

    const fromHere = await list(`memberId=${there.id}`, ownerCookie);
    const fromThere = await list('limit=100', otherOwnerCookie);

    expect(fromHere.items).toEqual([]);
    expect(fromThere.items.map((item) => item.id)).toEqual([elsewhere.id]);
  });

  it('finds nothing after a cursor from another gym', async () => {
    const here = await createMember('Lee Here');
    await entry(here, new Date('2026-12-14T08:00:00Z'));
    await entry(here, new Date('2026-12-14T09:00:00Z'));
    const page = await list(`memberId=${here.id}&limit=1`);

    const response = await as(otherOwnerCookie)
      .get(`/checkins?limit=1&cursor=${page.nextCursor ?? ''}`)
      .expect(200);

    expect((response.body as CheckinList).items).toEqual([]);
  });
});
