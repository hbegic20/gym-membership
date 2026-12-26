import { auditLog, createDatabase, devices, type DatabaseConnection } from '@gym/db';
import type { CurrentDevice, Device, DeviceList } from '@gym/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { and, asc, eq, sql } from 'drizzle-orm';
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
let ownerId: string;
let receptionCookie: string;
let memberCookie: string;
let otherOwnerCookie: string;

const server = () => app.getHttpServer();
const MISSING_ID = '019b1a2c-3d4e-7f00-8a00-0000000000ff';

const as = (cookie: string) => ({
  get: (path: string) => request(server()).get(`/api/v1${path}`).set('Cookie', cookie),
  post: (path: string, body?: object) =>
    request(server())
      .post(`/api/v1${path}`)
      .set('Cookie', cookie)
      .set('Origin', APP_URL)
      .send(body),
});

function setCookies(response: { headers: Record<string, unknown> }): string[] {
  const cookies = response.headers['set-cookie'];
  return Array.isArray(cookies) ? (cookies as string[]) : [];
}

function deviceSetCookie(response: { headers: Record<string, unknown> }): string {
  const cookie = setCookies(response).find((value) => value.startsWith(`${DEVICE_COOKIE}=`));
  if (!cookie) {
    throw new Error('The response did not set the device cookie');
  }
  return cookie;
}

async function pairDevice(
  cookie = ownerCookie,
  kind: Device['kind'] = 'reception_pc',
): Promise<{ device: Device; deviceCookie: string; token: string }> {
  const response = await as(cookie).post('/devices', { name: 'Front desk', kind }).expect(201);
  const deviceCookie = deviceSetCookie(response).split(';')[0] ?? '';
  return {
    device: response.body as Device,
    deviceCookie,
    token: deviceCookie.slice(DEVICE_COOKIE.length + 1),
  };
}

async function auditOf(deviceId: string) {
  return owner.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, 'device'), eq(auditLog.entityId, deviceId)))
    .orderBy(asc(auditLog.at), asc(auditLog.id));
}

beforeAll(async () => {
  app = await startApp(testConfig(), inbox);
  owner = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 2 });
  gym = await createTestGym();
  otherGym = await createTestGym('Other Gym');
  const signedInOwner = await signInAs(server(), inbox, gym, 'owner');
  ownerCookie = signedInOwner.cookie;
  ownerId = signedInOwner.id;
  receptionCookie = (await signInAs(server(), inbox, gym, 'reception')).cookie;
  memberCookie = (await signInAs(server(), inbox, gym, 'member')).cookie;
  otherOwnerCookie = (await signInAs(server(), inbox, otherGym, 'owner')).cookie;
});

afterAll(async () => {
  await app.close();
  await owner.close();
});

describe('pairing a device', () => {
  it('creates the device and pairs this browser with an HttpOnly cookie', async () => {
    const response = await as(ownerCookie)
      .post('/devices', { name: ' Front desk ', kind: 'reception_pc' })
      .expect(201);

    expect(response.body).toEqual({
      id: expect.any(String),
      name: 'Front desk',
      kind: 'reception_pc',
      lastSeenAt: null,
      revokedAt: null,
      createdAt: expect.any(String),
    });
    const cookie = deviceSetCookie(response);
    expect(cookie).toMatch(/; HttpOnly/);
    expect(cookie).toMatch(/; SameSite=Lax/);
    expect(cookie).toMatch(/; Path=\//);
    expect(cookie).toMatch(/; Max-Age=34560000/);
  });

  it('never returns the token in the body and stores only its hash', async () => {
    const { device, token } = await pairDevice();

    const [row] = await owner.db.select().from(devices).where(eq(devices.id, device.id));
    expect(JSON.stringify(device)).not.toContain(token);
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.createdBy).toBe(ownerId);
  });

  it('audits the new device with the owner as the actor', async () => {
    const { device } = await pairDevice();

    const [entry, ...rest] = await auditOf(device.id);
    expect(rest).toHaveLength(0);
    expect(entry).toMatchObject({
      orgId: gym.id,
      actorId: ownerId,
      actorDeviceId: null,
      action: 'create',
      before: null,
      after: device,
    });
  });

  it.each([
    { name: '', kind: 'tablet' },
    { name: 'Door', kind: 'turnstile' },
    { name: 'Front desk', kind: 'tablet', pairThisBrowser: true },
    { name: 'Front desk', kind: 'tablet', orgId: MISSING_ID },
  ])('refuses the device %o', async (body) => {
    const response = await as(ownerCookie).post('/devices', body).expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
    expect(setCookies(response).some((value) => value.startsWith(DEVICE_COOKIE))).toBe(false);
  });
});

describe('the current device', () => {
  it('describes the device and its gym, and renews the cookie', async () => {
    const { device, deviceCookie } = await pairDevice(ownerCookie, 'entrance_screen');

    const response = await request(server())
      .get('/api/v1/devices/current')
      .set('Cookie', deviceCookie)
      .expect(200);

    const body = response.body as CurrentDevice;
    expect(body.device).toMatchObject({ id: device.id, kind: 'entrance_screen' });
    expect(body.device.lastSeenAt).toEqual(expect.any(String));
    expect(body.gym).toEqual({ id: gym.id, name: 'Test Gym', slug: gym.slug });
    expect(deviceSetCookie(response).split(';')[0]).toBe(deviceCookie);
  });

  it('answers DEVICE_NOT_PAIRED to an owner session without a device cookie', async () => {
    const response = await as(ownerCookie).get('/devices/current').expect(401);

    expect(response.body.code).toBe('DEVICE_NOT_PAIRED');
  });

  it('answers DEVICE_NOT_PAIRED on the first request after revoking', async () => {
    const { device, deviceCookie } = await pairDevice();
    await request(server()).get('/api/v1/devices/current').set('Cookie', deviceCookie).expect(200);

    await as(ownerCookie).post(`/devices/${device.id}/revoke`).expect(200);

    const response = await request(server())
      .get('/api/v1/devices/current')
      .set('Cookie', deviceCookie)
      .expect(401);
    expect(response.body.code).toBe('DEVICE_NOT_PAIRED');
    expect(deviceSetCookie(response)).toMatch(/^gym_device=; .*Expires=Thu, 01 Jan 1970/);
  });

  it('does not let a device token reach the owner routes', async () => {
    const { deviceCookie } = await pairDevice();

    await request(server()).get('/api/v1/devices').set('Cookie', deviceCookie).expect(401);
  });
});

describe('listing and revoking', () => {
  it('lists active devices before revoked ones', async () => {
    const first = await pairDevice();
    const second = await pairDevice();
    await as(ownerCookie).post(`/devices/${first.device.id}/revoke`).expect(200);

    const { items } = (await as(ownerCookie).get('/devices').expect(200)).body as DeviceList;

    const ids = items.map((item) => item.id);
    expect(ids.indexOf(second.device.id)).toBeLessThan(ids.indexOf(first.device.id));
    const firstRevoked = items.findIndex((item) => item.revokedAt !== null);
    expect(items.slice(firstRevoked).every((item) => item.revokedAt !== null)).toBe(true);
  });

  it('revokes once: a second revoke changes nothing and writes no second audit row', async () => {
    const { device } = await pairDevice();

    const first = await as(ownerCookie).post(`/devices/${device.id}/revoke`).expect(200);
    const second = await as(ownerCookie).post(`/devices/${device.id}/revoke`).expect(200);

    expect(first.body.revokedAt).toEqual(expect.any(String));
    expect(second.body).toEqual(first.body);
    const entries = await auditOf(device.id);
    expect(entries.map((entry) => entry.action)).toEqual(['create', 'revoke']);
    expect(entries[1]).toMatchObject({ actorId: ownerId, before: device, after: first.body });
    const [row] = await owner.db.select().from(devices).where(eq(devices.id, device.id));
    expect(row?.revokedBy).toBe(ownerId);
  });

  it('keeps one revoke when two owners revoke at the same time', async () => {
    const { device } = await pairDevice();

    await Promise.all([
      as(ownerCookie).post(`/devices/${device.id}/revoke`).expect(200),
      as(ownerCookie).post(`/devices/${device.id}/revoke`).expect(200),
    ]);

    const entries = await auditOf(device.id);
    expect(entries.map((entry) => entry.action)).toEqual(['create', 'revoke']);
  });

  it('answers DEVICE_NOT_FOUND for an unknown device', async () => {
    const response = await as(ownerCookie).post(`/devices/${MISSING_ID}/revoke`).expect(404);

    expect(response.body.code).toBe('DEVICE_NOT_FOUND');
  });
});

describe('roles', () => {
  it.each([
    ['reception', () => receptionCookie],
    ['member', () => memberCookie],
  ])('refuses a %s on every owner route', async (_role, cookie) => {
    const { device } = await pairDevice();

    for (const call of [
      as(cookie()).get('/devices'),
      as(cookie()).post('/devices', { name: 'Front desk', kind: 'tablet' }),
      as(cookie()).post(`/devices/${device.id}/revoke`),
    ]) {
      const response = await call.expect(403);
      expect(response.body.code).toBe('FORBIDDEN');
      expect(setCookies(response).some((value) => value.startsWith(DEVICE_COOKIE))).toBe(false);
    }
    const [row] = await owner.db.select().from(devices).where(eq(devices.id, device.id));
    expect(row?.revokedAt).toBeNull();
  });

  it('refuses a request without a session', async () => {
    await request(server()).get('/api/v1/devices').expect(401);
  });
});

describe('org isolation', () => {
  it('never shows or revokes another gym devices', async () => {
    const { device } = await pairDevice();

    const listed = (await as(otherOwnerCookie).get('/devices').expect(200)).body as DeviceList;
    const revoked = await as(otherOwnerCookie).post(`/devices/${device.id}/revoke`).expect(404);

    expect(listed.items.map((item) => item.id)).not.toContain(device.id);
    expect(revoked.body.code).toBe('DEVICE_NOT_FOUND');
    const [row] = await owner.db.select().from(devices).where(eq(devices.id, device.id));
    expect(row?.revokedAt).toBeNull();
  });

  it('keeps a session of one gym and a device of another apart on the same request', async () => {
    const mine = await pairDevice();
    const theirs = await pairDevice(otherOwnerCookie);
    const both = `${ownerCookie}; ${theirs.deviceCookie}`;

    const listed = (await as(both).get('/devices').expect(200)).body as DeviceList;
    const current = (await as(both).get('/devices/current').expect(200)).body as CurrentDevice;

    expect(listed.items.map((item) => item.id)).toContain(mine.device.id);
    expect(listed.items.map((item) => item.id)).not.toContain(theirs.device.id);
    expect(current.device.id).toBe(theirs.device.id);
    expect(current.gym.id).toBe(otherGym.id);
  });

  it('gives a device only its own gym', async () => {
    const here = await pairDevice();
    const there = await pairDevice(otherOwnerCookie);

    const response = await request(server())
      .get('/api/v1/devices/current')
      .set('Cookie', here.deviceCookie)
      .expect(200);

    expect((response.body as CurrentDevice).gym.id).toBe(gym.id);
    const [otherRow] = await owner.db
      .select({ orgId: devices.orgId })
      .from(devices)
      .where(eq(devices.id, there.device.id));
    expect(otherRow?.orgId).toBe(otherGym.id);
    const [{ count } = { count: 0 }] = await owner.db
      .select({ count: sql<number>`count(*)::int` })
      .from(devices)
      .where(and(eq(devices.orgId, otherGym.id), eq(devices.id, here.device.id)));
    expect(count).toBe(0);
  });
});
