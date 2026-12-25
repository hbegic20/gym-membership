import { auditLog, createDatabase, users, type DatabaseConnection } from '@gym/db';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { requestCode, signInAs } from './auth-helpers';
import { FakeEmailSender } from './fake-email-sender';
import { APP_URL, startApp, testConfig } from './test-app';
import { createTestGym, type TestGym } from './test-gym';

const inbox = new FakeEmailSender();
let app: NestExpressApplication;
let owner: DatabaseConnection;
let gym: TestGym;

const server = () => app.getHttpServer();

function patchMe(cookie: string, body: object, origin = APP_URL) {
  return request(server())
    .patch('/api/v1/me')
    .set('Cookie', cookie)
    .set('Origin', origin)
    .send(body);
}

async function localeOf(userId: string) {
  const [user] = await owner.db
    .select({ locale: users.locale })
    .from(users)
    .where(eq(users.id, userId));
  return user?.locale;
}

beforeAll(async () => {
  app = await startApp(testConfig(), inbox);
  owner = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 2 });
  gym = await createTestGym();
});

afterAll(async () => {
  await app.close();
  await owner.close();
});

describe('changing my language', () => {
  it('saves the language, answers the updated account and audits it', async () => {
    const reception = await signInAs(server(), inbox, gym, 'reception');

    const response = await patchMe(reception.cookie, { locale: 'en' }).expect(200);

    expect(response.body.user).toMatchObject({ id: reception.id, locale: 'en' });
    expect(await localeOf(reception.id)).toBe('en');
    const entries = await owner.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'user'), eq(auditLog.entityId, reception.id)));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actorId: reception.id,
      action: 'update',
      before: { locale: 'bs' },
      after: { locale: 'en' },
    });
    expect(entries[0]?.after).toEqual({ id: reception.id, role: 'reception', locale: 'en' });
  });

  it('sends the next sign-in code in the new language', async () => {
    const member = await signInAs(server(), inbox, gym, 'member');
    await patchMe(member.cookie, { locale: 'en' }).expect(200);
    inbox.clear();

    await requestCode(server(), member.email).expect(200);
    await inbox.codeFor(member.email);

    expect(inbox.sent.at(-1)?.subject).toBe('Your Članarina sign-in code');
  });

  it('writes nothing when the language is already the saved one', async () => {
    const trainer = await signInAs(server(), inbox, gym, 'trainer');

    await patchMe(trainer.cookie, { locale: 'bs' }).expect(200);

    const entries = await owner.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'user'), eq(auditLog.entityId, trainer.id)));
    expect(entries).toHaveLength(0);
  });

  it('changes only the signed-in user', async () => {
    const first = await signInAs(server(), inbox, gym, 'owner');
    const second = await signInAs(server(), inbox, gym, 'owner');

    await patchMe(first.cookie, { locale: 'en' }).expect(200);

    expect(await localeOf(second.id)).toBe('bs');
  });

  it.each([
    ['an unsupported language', { locale: 'de' }],
    ['no language', {}],
    ['a role', { locale: 'en', role: 'owner' }],
    ['another user', { locale: 'en', id: '019b1a2c-3d4e-7f00-8a00-0000000000ff' }],
  ])('rejects %s', async (_case, body) => {
    const reception = await signInAs(server(), inbox, gym, 'reception');

    const response = await patchMe(reception.cookie, body).expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
    expect(await localeOf(reception.id)).toBe('bs');
  });

  it('refuses signed-out visitors and other sites', async () => {
    const reception = await signInAs(server(), inbox, gym, 'reception');

    await request(server())
      .patch('/api/v1/me')
      .set('Origin', APP_URL)
      .send({ locale: 'en' })
      .expect(401);
    await patchMe(reception.cookie, { locale: 'en' }, 'https://evil.example').expect(403);
    expect(await localeOf(reception.id)).toBe('bs');
  });
});
