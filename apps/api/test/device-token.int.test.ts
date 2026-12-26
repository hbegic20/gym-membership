import { createDatabase, devices, type DatabaseConnection } from '@gym/db';
import type { DeviceKind } from '@gym/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { DEVICE_COOKIE, hashDeviceToken, newDeviceToken } from '../src/auth/device-token';
import { signInAs } from './auth-helpers';
import { FakeEmailSender } from './fake-email-sender';
import { startApp, testConfig } from './test-app';
import { createTestGym, type TestGym } from './test-gym';

const inbox = new FakeEmailSender();
let app: NestExpressApplication;
let owner: DatabaseConnection;
let gym: TestGym;
let otherGym: TestGym;
let ownerId: string;
let otherOwnerId: string;

const server = () => app.getHttpServer();
const deviceCookie = (token: string) => `${DEVICE_COOKIE}=${token}`;

async function pairDevice(
  inGym: TestGym,
  createdBy: string,
  kind: DeviceKind = 'reception_pc',
): Promise<{ id: string; token: string }> {
  const token = newDeviceToken();
  const [row] = await owner.db
    .insert(devices)
    .values({
      orgId: inGym.id,
      name: 'Front desk',
      kind,
      tokenHash: hashDeviceToken(token),
      createdBy,
    })
    .returning({ id: devices.id });
  if (!row) {
    throw new Error('Device was not created');
  }
  return { id: row.id, token };
}

beforeAll(async () => {
  app = await startApp(testConfig(), inbox);
  owner = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 2 });
  gym = await createTestGym();
  otherGym = await createTestGym('Other Gym');
  ownerId = (await gym.login('owner')).id;
  otherOwnerId = (await otherGym.login('owner')).id;
});

afterAll(async () => {
  await app.close();
  await owner.close();
});

describe('device token access rule', () => {
  it('puts the gym and device of the token into the request context, with no user', async () => {
    const here = await pairDevice(gym, ownerId);
    const there = await pairDevice(otherGym, otherOwnerId);

    const first = await request(server())
      .get('/api/v1/test/access/device')
      .set('Cookie', deviceCookie(here.token))
      .expect(200);
    const second = await request(server())
      .get('/api/v1/test/access/device')
      .set('Cookie', deviceCookie(there.token))
      .expect(200);

    expect(first.body).toEqual({ orgId: gym.id, deviceId: here.id });
    expect(second.body).toEqual({ orgId: otherGym.id, deviceId: there.id });
  });

  it('renews the cookie on every request the device makes', async () => {
    const device = await pairDevice(gym, ownerId);

    const response = await request(server())
      .get('/api/v1/test/access/device')
      .set('Cookie', deviceCookie(device.token))
      .expect(200);

    const cookies = response.headers['set-cookie'] as unknown as string[];
    expect(cookies.find((cookie) => cookie.startsWith(`${DEVICE_COOKIE}=`))).toMatch(
      new RegExp(
        `^${DEVICE_COOKIE}=${device.token}; Max-Age=34560000; Path=/;.*HttpOnly.*SameSite=Lax`,
      ),
    );
  });

  it.each([
    ['no cookie', null],
    ['an unknown token', newDeviceToken()],
    ['a malformed token', 'not-a-token'],
    ['an empty cookie', ''],
  ])('answers DEVICE_NOT_PAIRED for %s', async (_name, token) => {
    const call = request(server()).get('/api/v1/test/access/device');
    const response = await (token === null ? call : call.set('Cookie', deviceCookie(token))).expect(
      401,
    );

    expect(response.body.code).toBe('DEVICE_NOT_PAIRED');
  });

  it('answers DEVICE_NOT_PAIRED on the first request after the device is revoked', async () => {
    const device = await pairDevice(gym, ownerId);
    await request(server())
      .get('/api/v1/test/access/device')
      .set('Cookie', deviceCookie(device.token))
      .expect(200);

    await owner.db
      .update(devices)
      .set({ revokedAt: sql`now()`, revokedBy: ownerId })
      .where(eq(devices.id, device.id));

    const response = await request(server())
      .get('/api/v1/test/access/device')
      .set('Cookie', deviceCookie(device.token))
      .expect(401);
    expect(response.body.code).toBe('DEVICE_NOT_PAIRED');
  });

  it('clears the cookie of a revoked or unknown device, so the browser stops sending it', async () => {
    const response = await request(server())
      .get('/api/v1/test/access/device')
      .set('Cookie', deviceCookie(newDeviceToken()))
      .expect(401);

    const cookies = response.headers['set-cookie'] as unknown as string[];
    expect(cookies.find((cookie) => cookie.startsWith(`${DEVICE_COOKIE}=`))).toMatch(
      /^gym_device=; Path=\/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax$/,
    );
  });

  it('does not set or clear any cookie when no device cookie was sent', async () => {
    const response = await request(server()).get('/api/v1/test/access/device').expect(401);

    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('does not accept a staff session in place of a device token', async () => {
    const signedIn = await signInAs(server(), inbox, gym, 'owner');

    const response = await request(server())
      .get('/api/v1/test/access/device')
      .set('Cookie', signedIn.cookie)
      .expect(401);

    expect(response.body.code).toBe('DEVICE_NOT_PAIRED');
  });

  it('refuses a device of a kind the route does not allow', async () => {
    const desk = await pairDevice(gym, ownerId, 'reception_pc');
    const screen = await pairDevice(gym, ownerId, 'entrance_screen');

    const refused = await request(server())
      .get('/api/v1/test/access/screen')
      .set('Cookie', deviceCookie(desk.token))
      .expect(403);
    await request(server())
      .get('/api/v1/test/access/screen')
      .set('Cookie', deviceCookie(screen.token))
      .expect(200);

    expect(refused.body.code).toBe('FORBIDDEN');
  });

  it('records when the device was last seen, at most once a minute', async () => {
    const device = await pairDevice(gym, ownerId);
    const lastSeen = async () =>
      (
        await owner.db
          .select({ at: devices.lastSeenAt })
          .from(devices)
          .where(eq(devices.id, device.id))
      )[0]?.at;

    expect(await lastSeen()).toBeNull();
    await request(server())
      .get('/api/v1/test/access/device')
      .set('Cookie', deviceCookie(device.token));
    const first = await lastSeen();
    await request(server())
      .get('/api/v1/test/access/device')
      .set('Cookie', deviceCookie(device.token));

    expect(first).toBeInstanceOf(Date);
    expect(await lastSeen()).toEqual(first);
  });
});
