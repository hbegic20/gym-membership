import { randomUUID } from 'node:crypto';
import {
  auditLog,
  checkins,
  createDatabase,
  devices,
  members,
  memberships,
  offlineScans,
  type DatabaseConnection,
} from '@gym/db';
import {
  base32Decode,
  buildQrPayload,
  totpAt,
  totpStep,
  type Member,
  type MemberQrSecret,
  type OfflineShown,
  type Plan,
  type SyncCheckinsResult,
} from '@gym/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { and, asc, eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { DEVICE_COOKIE, hashDeviceToken, newDeviceToken } from '../src/auth/device-token';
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
let ownerId: string;
let receptionCookie: string;
let desk: string;
let tablet: string;
let otherDesk: string;
let monthly: Plan;
let sequence = 0;

const server = () => app.getHttpServer();
const key = () => randomUUID();
const MINUTE = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const as = (cookie: string) => ({
  get: (path: string) => request(server()).get(`/api/v1${path}`).set('Cookie', cookie),
  post: (path: string, body?: object) =>
    request(server())
      .post(`/api/v1${path}`)
      .set('Cookie', cookie)
      .set('Origin', APP_URL)
      .send(body),
});

interface Item {
  code: string;
  scannedAt: string;
  shown?: OfflineShown;
  idempotencyKey?: string;
}

function itemOf({ code, scannedAt, shown = 'ok', idempotencyKey = key() }: Item) {
  return { code, scannedAt, shown, idempotencyKey };
}

async function sync(items: Item[], device = desk): Promise<SyncCheckinsResult> {
  return (
    await as(device)
      .post('/checkins/sync', { items: items.map(itemOf) })
      .expect(200)
  ).body as SyncCheckinsResult;
}

async function pairDevice(cookie: string, kind: string): Promise<string> {
  const response = await as(cookie)
    .post('/devices', { name: `Device ${kind}`, kind })
    .expect(201);
  const cookies = response.headers['set-cookie'] as unknown as string[];
  return cookies.find((value) => value.startsWith(`${DEVICE_COOKIE}=`))?.split(';')[0] ?? '';
}

async function deskPairedDaysAgo(orgId: string, createdBy: string, days: number) {
  const token = newDeviceToken();
  await owner.db.insert(devices).values({
    orgId,
    name: 'Old desk',
    kind: 'reception_pc',
    tokenHash: hashDeviceToken(token),
    createdBy,
    createdAt: new Date(Date.now() - days * 24 * 60 * MINUTE),
  });
  return `${DEVICE_COOKIE}=${token}`;
}

async function memberWithCard(paid = true, cookie = receptionCookie) {
  const member = (await as(cookie).post('/members', { name: 'Alex Morgan' }).expect(201))
    .body as Member;
  if (paid) {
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
  sequence += 1;
  const card = `SYNC-${sequence.toString().padStart(5, '0')}`;
  await as(cookie)
    .post(`/members/${member.id}/credentials`, { type: 'card', code: card })
    .expect(201);
  return { member, card };
}

async function startPacksEarlier(memberId: string, days: number) {
  await owner.db
    .update(memberships)
    .set({
      startsOn: sql`${memberships.startsOn} - ${days}::int`,
      endsOn: sql`${memberships.endsOn} - ${days}::int`,
      createdAt: sql`${memberships.createdAt} - make_interval(days => ${days})`,
    })
    .where(eq(memberships.memberId, memberId));
}

async function qrOf(member: Member) {
  const signedIn = await signInAs(server(), inbox, gym, 'member');
  await owner.db.update(members).set({ userId: signedIn.id }).where(eq(members.id, member.id));
  const secret = (await as(signedIn.cookie).get('/me/qr-secret').expect(200))
    .body as MemberQrSecret;
  return async (at: Date) =>
    buildQrPayload(
      secret.handle,
      await totpAt(base32Decode(secret.secret), totpStep(at.getTime())),
    );
}

async function checkinsOf(memberId: string) {
  return owner.db
    .select()
    .from(checkins)
    .where(eq(checkins.memberId, memberId))
    .orderBy(asc(checkins.at), asc(checkins.id));
}

async function offlineScansOf(idempotencyKey: string) {
  return owner.db
    .select()
    .from(offlineScans)
    .where(eq(offlineScans.idempotencyKey, idempotencyKey));
}

beforeAll(async () => {
  app = await startApp(testConfig(), inbox);
  owner = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 2 });
  gym = await createTestGym();
  otherGym = await createTestGym('Other Gym');
  const gymOwner = await signInAs(server(), inbox, gym, 'owner');
  ownerCookie = gymOwner.cookie;
  ownerId = gymOwner.id;
  receptionCookie = (await signInAs(server(), inbox, gym, 'reception')).cookie;
  const otherOwner = await signInAs(server(), inbox, otherGym, 'owner');
  desk = await deskPairedDaysAgo(gym.id, ownerId, 10);
  tablet = await pairDevice(ownerCookie, 'tablet');
  otherDesk = await deskPairedDaysAgo(otherGym.id, otherOwner.id, 10);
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

describe('syncing offline scans', () => {
  it('stores an entry at its scan time, marked offline, and keeps what the PC showed', async () => {
    const { member, card } = await memberWithCard();
    await startPacksEarlier(member.id, 2);
    const scannedAt = ago(20 * MINUTE);
    const idempotencyKey = key();

    const { items } = await sync([{ code: card, scannedAt, idempotencyKey }]);

    expect(items).toEqual([
      {
        idempotencyKey,
        outcome: { kind: 'synced', outcome: 'ok', reason: 'active', mismatch: false },
      },
    ]);
    const [entry] = await checkinsOf(member.id);
    expect(entry).toMatchObject({ result: 'ok', offline: true, idempotencyKey });
    expect(entry?.at.toISOString()).toBe(scannedAt);
    const [scan] = await offlineScansOf(idempotencyKey);
    expect(scan).toMatchObject({
      orgId: gym.id,
      memberId: member.id,
      checkinId: entry?.id,
      scannedCodeHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      shown: 'ok',
      outcome: 'ok',
      reason: 'active',
      mismatch: false,
    });
    expect(scan?.scannedAt.toISOString()).toBe(scannedAt);
    const audited = await owner.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'offline_scan'), eq(auditLog.entityId, scan?.id ?? '')));
    expect(audited).toHaveLength(1);
  });

  it('ignores a pack bought after the scan, so the entry is a mismatch', async () => {
    const { member, card } = await memberWithCard();
    const idempotencyKey = key();

    const { items } = await sync([{ code: card, scannedAt: ago(2 * MINUTE), idempotencyKey }]);

    expect(items[0]?.outcome).toEqual({
      kind: 'synced',
      outcome: 'denied',
      reason: 'member_pending',
      mismatch: true,
    });
    expect(await checkinsOf(member.id)).toHaveLength(1);
  });

  it('checks a QR code at its scan time: a fresh one passes, a replayed screenshot does not', async () => {
    const { member } = await memberWithCard();
    await startPacksEarlier(member.id, 2);
    const qr = await qrOf(member);
    const scannedAt = new Date(Date.now() - 30 * MINUTE);
    const fresh = await qr(scannedAt);
    const screenshotTime = new Date(scannedAt.getTime() - 10 * MINUTE);

    const { items } = await sync([
      { code: fresh, scannedAt: scannedAt.toISOString() },
      {
        code: await qr(screenshotTime),
        scannedAt: new Date(scannedAt.getTime() + 5 * MINUTE).toISOString(),
      },
    ]);

    expect(items.map((item) => item.outcome)).toEqual([
      { kind: 'synced', outcome: 'ok', reason: 'active', mismatch: false },
      { kind: 'synced', outcome: 'denied', reason: 'code_expired', mismatch: true },
    ]);
  });

  it('catches a card passed back within 2 minutes as a repeat, without a second visit', async () => {
    const { member, card } = await memberWithCard();
    await startPacksEarlier(member.id, 2);
    const second = key();

    const { items } = await sync([
      { code: card, scannedAt: ago(10 * MINUTE) },
      { code: card, scannedAt: ago(9 * MINUTE), idempotencyKey: second },
    ]);

    expect(items[1]?.outcome).toEqual({
      kind: 'synced',
      outcome: 'repeat',
      reason: null,
      mismatch: true,
    });
    expect(await checkinsOf(member.id)).toHaveLength(1);
    expect(await offlineScansOf(second)).toEqual([
      expect.objectContaining({ outcome: 'repeat', checkinId: null, memberId: member.id }),
    ]);
  });

  it('keeps an unknown code, and calls it a mismatch only when the PC let someone in', async () => {
    const quiet = key();
    const loud = key();

    const { items } = await sync([
      { code: 'NOPE-0001', scannedAt: ago(MINUTE), shown: 'unknown', idempotencyKey: quiet },
      { code: 'NOPE-0002', scannedAt: ago(MINUTE), shown: 'ok', idempotencyKey: loud },
      { code: 'not a code!', scannedAt: ago(MINUTE), shown: 'unknown' },
    ]);

    expect(items.map((item) => item.outcome)).toEqual([
      { kind: 'synced', outcome: 'unknown', reason: null, mismatch: false },
      { kind: 'synced', outcome: 'unknown', reason: null, mismatch: true },
      { kind: 'synced', outcome: 'unknown', reason: null, mismatch: false },
    ]);
    expect(await offlineScansOf(loud)).toEqual([
      expect.objectContaining({ memberId: null, checkinId: null, mismatch: true }),
    ]);
  });

  it('agrees with a denial the PC already showed', async () => {
    const { card } = await memberWithCard(false);

    const { items } = await sync([{ code: card, scannedAt: ago(MINUTE), shown: 'denied' }]);

    expect(items[0]?.outcome).toMatchObject({ outcome: 'denied', mismatch: false });
  });
});

describe('what sync refuses', () => {
  it('refuses scans older than 7 days or in the future, stores nothing, and goes on', async () => {
    const { member, card } = await memberWithCard();
    await startPacksEarlier(member.id, 2);
    const old = key();
    const future = key();

    const { items } = await sync([
      { code: card, scannedAt: ago(8 * 24 * 60 * MINUTE), idempotencyKey: old },
      {
        code: card,
        scannedAt: new Date(Date.now() + 10 * MINUTE).toISOString(),
        idempotencyKey: future,
      },
      { code: card, scannedAt: ago(MINUTE) },
    ]);

    expect(items.map((item) => item.outcome)).toEqual([
      { kind: 'error', code: 'SYNC_ITEM_TOO_OLD' },
      { kind: 'error', code: 'SYNC_ITEM_IN_FUTURE' },
      { kind: 'synced', outcome: 'ok', reason: 'active', mismatch: false },
    ]);
    expect(await offlineScansOf(old)).toEqual([]);
    expect(await offlineScansOf(future)).toEqual([]);
    expect(await checkinsOf(member.id)).toHaveLength(1);
  });
});

describe('retries', () => {
  it('answers a retried batch with the first outcomes and stores everything once', async () => {
    const { member, card } = await memberWithCard();
    await startPacksEarlier(member.id, 2);
    const batch = [
      { code: card, scannedAt: ago(10 * MINUTE), idempotencyKey: key() },
      { code: card, scannedAt: ago(9 * MINUTE), idempotencyKey: key() },
    ];

    const first = await sync(batch);
    const again = await sync(batch);

    expect(again).toEqual(first);
    expect(await checkinsOf(member.id)).toHaveLength(1);
  });

  it('stores a scan once when two syncs of it arrive at once', async () => {
    const { member, card } = await memberWithCard();
    await startPacksEarlier(member.id, 2);
    const item = { code: card, scannedAt: ago(5 * MINUTE), idempotencyKey: key() };

    const [one, two] = await Promise.all([sync([item]), sync([item])]);

    expect(one).toEqual(two);
    expect(await checkinsOf(member.id)).toHaveLength(1);
    expect(await offlineScansOf(item.idempotencyKey)).toHaveLength(1);
  });

  it('refuses another desk replaying this desk’s key', async () => {
    const { card } = await memberWithCard();
    const second = await pairDevice(ownerCookie, 'reception_pc');
    const item = { code: card, scannedAt: ago(MINUTE), idempotencyKey: key() };
    await sync([item]);

    const { items } = await sync([item], second);

    expect(items[0]?.outcome).toEqual({ kind: 'error', code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('refuses a key that an online scan already used', async () => {
    const { member, card } = await memberWithCard();
    await startPacksEarlier(member.id, 2);
    const idempotencyKey = key();
    await as(desk).post('/checkins/scan', { code: card, idempotencyKey }).expect(200);

    const { items } = await sync([{ code: card, scannedAt: ago(10 * MINUTE), idempotencyKey }]);

    expect(items[0]?.outcome).toEqual({ kind: 'error', code: 'IDEMPOTENCY_KEY_REUSED' });
    expect(await offlineScansOf(idempotencyKey)).toEqual([]);
  });

  it('answers each item even when two syncs race on one key with different codes', async () => {
    const { card } = await memberWithCard();
    const idempotencyKey = key();
    const scannedAt = ago(MINUTE);

    const results = await Promise.all([
      sync([
        { code: card, scannedAt, idempotencyKey },
        { code: 'NOPE-0100', scannedAt },
      ]),
      sync([
        { code: 'NOPE-0101', scannedAt, idempotencyKey },
        { code: 'NOPE-0102', scannedAt },
      ]),
    ]);

    for (const { items } of results) {
      expect(items).toHaveLength(2);
      expect(items[1]?.outcome.kind).toBe('synced');
    }
    expect(
      results.map(({ items }) => items[0]?.outcome).filter((outcome) => outcome?.kind === 'error'),
    ).toEqual([{ kind: 'error', code: 'IDEMPOTENCY_KEY_REUSED' }]);
  });

  it('refuses a key that was used for another code', async () => {
    const { card } = await memberWithCard();
    const idempotencyKey = key();
    await sync([{ code: card, scannedAt: ago(MINUTE), idempotencyKey }]);

    const { items } = await sync([{ code: 'OTHER-0001', scannedAt: ago(MINUTE), idempotencyKey }]);

    expect(items[0]?.outcome).toEqual({ kind: 'error', code: 'IDEMPOTENCY_KEY_REUSED' });
  });
});

describe('limits', () => {
  it('stops a desk that syncs too many unknown codes, like /scan does', async () => {
    const guesser = await deskPairedDaysAgo(gym.id, ownerId, 10);
    const guesses = Array.from({ length: 22 }, (_, index) => ({
      code: `GUESS-${index.toString().padStart(4, '0')}`,
      scannedAt: ago(MINUTE),
      shown: 'unknown' as const,
    }));

    const { items } = await sync(guesses, guesser);

    expect(items.slice(0, 20).every((item) => item.outcome.kind === 'synced')).toBe(true);
    expect(items.slice(20).map((item) => item.outcome)).toEqual([
      { kind: 'error', code: 'RATE_LIMITED' },
      { kind: 'error', code: 'RATE_LIMITED' },
    ]);
  });

  it('still answers a retried batch from what was stored after the limit trips', async () => {
    const guesser = await deskPairedDaysAgo(gym.id, ownerId, 10);
    const guesses = Array.from({ length: 21 }, (_, index) => ({
      code: `RETRY-${index.toString().padStart(4, '0')}`,
      scannedAt: ago(MINUTE),
      shown: 'unknown' as const,
      idempotencyKey: key(),
    }));
    const first = await sync(guesses, guesser);

    const again = await sync(guesses, guesser);

    expect(again.items.slice(0, 20)).toEqual(first.items.slice(0, 20));
    expect(again.items[20]?.outcome).toEqual({ kind: 'error', code: 'RATE_LIMITED' });
  });

  it('refuses a scan dated before the desk was set up', async () => {
    const { card } = await memberWithCard();
    const fresh = await pairDevice(ownerCookie, 'reception_pc');

    const { items } = await sync([{ code: card, scannedAt: ago(10 * MINUTE) }], fresh);

    expect(items[0]?.outcome).toEqual({ kind: 'error', code: 'SYNC_ITEM_TOO_OLD' });
  });
});

describe('what is kept', () => {
  it('keeps no card code in the audit log or the offline scan, only a hash', async () => {
    const { card } = await memberWithCard();
    const idempotencyKey = key();
    await sync([{ code: card, scannedAt: ago(MINUTE), idempotencyKey }]);

    const [scan] = await offlineScansOf(idempotencyKey);
    const audited = await owner.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'offline_scan'), eq(auditLog.entityId, scan?.id ?? '')));

    expect(JSON.stringify(scan)).not.toContain(card);
    expect(scan?.scannedCodeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(audited)).not.toContain(card);
  });
});

describe('the offline_scans table', () => {
  it('cannot be changed or emptied, even by the table owner', async () => {
    const { card } = await memberWithCard();
    const idempotencyKey = key();
    await sync([{ code: card, scannedAt: ago(MINUTE), idempotencyKey }]);

    await expect(
      owner.db
        .update(offlineScans)
        .set({ shown: 'denied' })
        .where(eq(offlineScans.idempotencyKey, idempotencyKey)),
    ).rejects.toThrow();
    await expect(
      owner.db.delete(offlineScans).where(eq(offlineScans.idempotencyKey, idempotencyKey)),
    ).rejects.toThrow();
  });
});

describe('who may sync', () => {
  it('lets only a reception PC sync', async () => {
    const body = { items: [itemOf({ code: 'CARD-0001', scannedAt: ago(MINUTE) })] };

    expect((await as(tablet).post('/checkins/sync', body).expect(403)).body.code).toBe('FORBIDDEN');
    for (const cookie of [ownerCookie, receptionCookie]) {
      expect((await as(cookie).post('/checkins/sync', body).expect(401)).body.code).toBe(
        'DEVICE_NOT_PAIRED',
      );
    }
  });
});

describe('org isolation', () => {
  it('never finds another gym’s card and stores nothing in that gym', async () => {
    const { member, card } = await memberWithCard();
    const idempotencyKey = key();

    const { items } = await sync(
      [{ code: card, scannedAt: ago(MINUTE), idempotencyKey }],
      otherDesk,
    );

    expect(items[0]?.outcome).toMatchObject({ outcome: 'unknown', mismatch: true });
    expect(await checkinsOf(member.id)).toEqual([]);
    expect(await offlineScansOf(idempotencyKey)).toEqual([
      expect.objectContaining({ orgId: otherGym.id, memberId: null }),
    ]);
  });
});
