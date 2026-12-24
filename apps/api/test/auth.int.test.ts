import { createDatabase, users, verifications } from '@gym/db';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { eq, like } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { requestCode, sessionCookie, signIn } from './auth-helpers';
import { FakeEmailSender } from './fake-email-sender';
import { APP_URL, startApp, testConfig } from './test-app';
import { createTestGym, type TestGym } from './test-gym';

const inbox = new FakeEmailSender();
let app: NestExpressApplication;
let gym: TestGym;
const server = () => app.getHttpServer();

async function signedInAs(role: Parameters<TestGym['login']>[0], target: TestGym = gym) {
  const login = await target.login(role);
  await requestCode(server(), login.email).expect(200);
  const response = await signIn(server(), login.email, await inbox.codeFor(login.email)).expect(
    200,
  );
  return { ...login, cookie: sessionCookie(response) };
}

beforeAll(async () => {
  app = await startApp(testConfig(), inbox);
  gym = await createTestGym();
});

beforeEach(() => {
  inbox.clear();
});

afterAll(async () => {
  await app.close();
});

describe('signing in with an email code', () => {
  it('signs in with the emailed code and returns the user and their gym', async () => {
    const owner = await signedInAs('owner');

    const response = await request(server())
      .get('/api/v1/me')
      .set('Cookie', owner.cookie)
      .expect(200);

    expect(response.body).toEqual({
      user: { id: owner.id, name: 'Test owner', email: owner.email, role: 'owner', locale: 'bs' },
      gym: { id: gym.id, name: 'Test Gym', slug: gym.slug },
    });
  });

  it('sets an HttpOnly, SameSite=Lax session cookie', async () => {
    const login = await gym.login('reception');
    await requestCode(server(), login.email).expect(200);

    const response = await signIn(server(), login.email, await inbox.codeFor(login.email)).expect(
      200,
    );
    const cookie = (response.headers['set-cookie'] as unknown as string[]).find((value) =>
      value.startsWith('gym.session_token='),
    );

    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('writes the code email in the user language', async () => {
    const english = await gym.login('reception', 'en');
    const bosnian = await gym.login('reception', 'bs');

    await requestCode(server(), english.email).expect(200);
    await requestCode(server(), bosnian.email).expect(200);
    await inbox.codeFor(english.email);
    await inbox.codeFor(bosnian.email);

    const subjects = inbox.sent.map((message) => [message.to, message.subject]);
    expect(subjects).toContainEqual([english.email, 'Your Članarina sign-in code']);
    expect(subjects).toContainEqual([bosnian.email, 'Kod za prijavu u Članarinu']);
  });

  it('stores only a hash of the code', async () => {
    const login = await gym.login('reception');
    await requestCode(server(), login.email).expect(200);
    const code = await inbox.codeFor(login.email);

    const { db, close } = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 1 });
    try {
      const rows = await db
        .select({ value: verifications.value })
        .from(verifications)
        .where(like(verifications.identifier, `%${login.email}%`));

      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row.value).not.toContain(code);
      }
    } finally {
      await close();
    }
  });

  it('answers an unknown email exactly like a known one, without sending or creating anything', async () => {
    const known = await gym.login('reception');
    const unknownEmail = `nobody-${Date.now()}@example.com`;

    const knownResponse = await requestCode(server(), known.email).expect(200);
    const unknownResponse = await requestCode(server(), unknownEmail).expect(200);
    await inbox.codeFor(known.email);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(unknownResponse.body).toEqual(knownResponse.body);
    expect(inbox.sent.some((message) => message.to === unknownEmail)).toBe(false);
    const { db, close } = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 1 });
    try {
      expect(await db.select().from(users).where(eq(users.email, unknownEmail))).toEqual([]);
    } finally {
      await close();
    }
  });

  it('fails a sign-in for an unknown email exactly like for a known one, on every try and after expiry', async () => {
    const known = await gym.login('reception');
    const unknownEmail = `nobody-${Date.now()}@example.com`;
    await requestCode(server(), known.email).expect(200);
    await requestCode(server(), unknownEmail).expect(200);
    const code = await inbox.codeFor(known.email);
    const wrong = code === '000000' ? '111111' : '000000';

    const pairs: [number, unknown, number, unknown][] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const forKnown = await signIn(server(), known.email, wrong);
      const forUnknown = await signIn(server(), unknownEmail, wrong);
      pairs.push([forKnown.status, forKnown.body, forUnknown.status, forUnknown.body]);
    }
    for (const [knownStatus, knownBody, unknownStatus, unknownBody] of pairs) {
      expect(knownStatus).toBe(400);
      expect([unknownStatus, unknownBody]).toEqual([knownStatus, knownBody]);
    }

    const fresh = await gym.login('reception');
    await requestCode(server(), fresh.email).expect(200);
    const freshCode = await inbox.codeFor(fresh.email);
    const { db, close } = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 1 });
    try {
      await db
        .update(verifications)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(like(verifications.identifier, `%${fresh.email}%`));
    } finally {
      await close();
    }
    const expired = await signIn(server(), fresh.email, freshCode);
    const unknown = await signIn(server(), unknownEmail, freshCode);

    expect([expired.status, expired.body]).toEqual([unknown.status, unknown.body]);
    expect(expired.headers['set-cookie']).toBeUndefined();
  });

  it('refuses a code type other than sign-in and sends nothing', async () => {
    const login = await gym.login('reception');

    const response = await request(server())
      .post('/api/auth/email-otp/send-verification-otp')
      .set('Origin', APP_URL)
      .send({ email: login.email, type: 'forget-password' });

    expect(response.status).toBe(400);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(inbox.sent).toEqual([]);
  });

  it('kills the code after three wrong tries', async () => {
    const login = await gym.login('reception');
    await requestCode(server(), login.email).expect(200);
    const code = await inbox.codeFor(login.email);
    const wrong = code === '000000' ? '111111' : '000000';

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await signIn(server(), login.email, wrong).expect((response) => {
        expect(response.status).toBeGreaterThanOrEqual(400);
      });
    }
    const late = await signIn(server(), login.email, code);

    expect(late.status).toBeGreaterThanOrEqual(400);
    expect(late.headers['set-cookie']).toBeUndefined();
  });

  it('accepts a code only once', async () => {
    const login = await gym.login('reception');
    await requestCode(server(), login.email).expect(200);
    const code = await inbox.codeFor(login.email);
    await signIn(server(), login.email, code).expect(200);

    const again = await signIn(server(), login.email, code);

    expect(again.status).toBeGreaterThanOrEqual(400);
  });

  it('signs out', async () => {
    const owner = await signedInAs('owner');

    await request(server())
      .post('/api/auth/sign-out')
      .set('Origin', APP_URL)
      .set('Cookie', owner.cookie)
      .expect(200);

    await request(server()).get('/api/v1/me').set('Cookie', owner.cookie).expect(401);
  });
});

describe('Better Auth routes we do not use', () => {
  it.each([
    ['post', '/api/auth/update-user'],
    ['post', '/api/auth/email-otp/reset-password'],
    ['post', '/api/auth/forget-password/email-otp'],
    ['post', '/api/auth/email-otp/request-password-reset'],
    ['post', '/api/auth/email-otp/check-verification-otp'],
    ['post', '/api/auth/delete-user'],
    ['get', '/api/auth/list-accounts'],
  ] as const)('answer 404: %s %s', async (method, path) => {
    const owner = await signedInAs('owner');

    const response = await request(server())
      [method](path)
      .set('Origin', APP_URL)
      .set('Cookie', owner.cookie)
      .send({ name: 'Changed', image: 'javascript:alert(1)' });

    expect(response.status).toBe(404);
    expect(response.body.code).toBe('NOT_FOUND');
  });
});

describe('access rules', () => {
  it('answers 401 without a session', async () => {
    const response = await request(server()).get('/api/v1/me').expect(401);

    expect(response.body.code).toBe('UNAUTHENTICATED');
  });

  it('answers 401 for a made-up session cookie', async () => {
    await request(server())
      .get('/api/v1/me')
      .set('Cookie', 'gym.session_token=forged.value')
      .expect(401);
  });

  it.each([
    ['owner', '/api/v1/test/access/owner', 200],
    ['reception', '/api/v1/test/access/owner', 403],
    ['reception', '/api/v1/test/access/staff', 200],
    ['trainer', '/api/v1/test/access/staff', 200],
    ['member', '/api/v1/test/access/staff', 403],
    ['member', '/api/v1/test/access/member', 200],
    ['owner', '/api/v1/test/access/member', 403],
  ] as const)('a %s calling %s gets %i', async (role, path, status) => {
    const user = await signedInAs(role);

    const response = await request(server()).get(path).set('Cookie', user.cookie).expect(status);

    if (status === 403) {
      expect(response.body.code).toBe('FORBIDDEN');
    }
  });

  it('refuses a route that declares no access rule, even when signed in', async () => {
    const owner = await signedInAs('owner');

    const response = await request(server())
      .get('/api/v1/test/access/undeclared')
      .set('Cookie', owner.cookie)
      .expect(500);

    expect(response.body.code).toBe('INTERNAL_ERROR');
  });

  it('puts the signed-in user gym into the request context, never another gym', async () => {
    const otherGym = await createTestGym('Other Gym');
    const here = await signedInAs('reception');
    const there = await signedInAs('reception', otherGym);

    const first = await request(server())
      .get('/api/v1/test/access/signed-in')
      .set('Cookie', here.cookie);
    const second = await request(server())
      .get('/api/v1/test/access/signed-in')
      .set('Cookie', there.cookie);

    expect(first.body).toEqual({ orgId: gym.id, role: 'reception' });
    expect(second.body).toEqual({ orgId: otherGym.id, role: 'reception' });
  });
});

describe('cross-site requests', () => {
  it('refuses a state-changing request from another website, even with a valid session', async () => {
    const owner = await signedInAs('owner');

    const response = await request(server())
      .post('/api/v1/test/access/change')
      .set('Origin', 'https://evil.example')
      .set('Cookie', owner.cookie)
      .expect(403);

    expect(response.body.code).toBe('FORBIDDEN');
  });

  it('allows it from the web app', async () => {
    const owner = await signedInAs('owner');

    await request(server())
      .post('/api/v1/test/access/change')
      .set('Origin', APP_URL)
      .set('Cookie', owner.cookie)
      .expect(201);
  });

  it('refuses a state-changing request that sends a cookie but no Origin', async () => {
    const owner = await signedInAs('owner');

    await request(server())
      .post('/api/v1/test/access/change')
      .set('Cookie', owner.cookie)
      .expect(403);
  });

  it('refuses Origin: null', async () => {
    await request(server()).post('/api/v1/test/plans').set('Origin', 'null').send({}).expect(403);
  });

  it('lets a client without cookies call without an Origin', async () => {
    const response = await request(server()).post('/api/v1/test/plans').send({});

    expect(response.status).toBe(400);
  });

  it('refuses a sign-in started by another website', async () => {
    const login = await gym.login('reception');

    const response = await request(server())
      .post('/api/auth/email-otp/send-verification-otp')
      .set('Origin', 'https://evil.example')
      .send({ email: login.email, type: 'sign-in' });

    expect(response.status).toBe(403);
    expect(inbox.sent).toEqual([]);
  });
});
