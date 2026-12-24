import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { requestCode } from './auth-helpers';
import { FakeEmailSender } from './fake-email-sender';
import { startApp, testConfig } from './test-app';
import { createTestGym, type TestGym } from './test-gym';

const inbox = new FakeEmailSender();
let app: NestExpressApplication;
let gym: TestGym;

beforeAll(async () => {
  app = await startApp(
    testConfig({
      TRUST_PROXY: '1',
      AUTH_CODES_PER_EMAIL_PER_HOUR: '2',
      AUTH_CODES_PER_EMAIL_AND_CLIENT_PER_HOUR: '1',
    }),
    inbox,
  );
  gym = await createTestGym();
});

afterAll(async () => {
  await app.close();
});

describe('login rate limits behind a trusted proxy', () => {
  it('limits codes per email even when the requests come from many addresses', async () => {
    const victim = await gym.login('reception');
    const from = (address: string) => ({ 'x-forwarded-for': address });

    await requestCode(app.getHttpServer(), victim.email, from('203.0.113.1')).expect(200);
    await requestCode(app.getHttpServer(), victim.email, from('203.0.113.2')).expect(200);
    const third = await requestCode(app.getHttpServer(), victim.email, from('203.0.113.3'));

    expect(third.status).toBe(429);
    await inbox.codeFor(victim.email);
    expect(inbox.sent.filter((message) => message.to === victim.email)).toHaveLength(2);
  });

  it('lets the real user ask for a code while one client floods their address', async () => {
    const victim = await gym.login('reception');

    await requestCode(app.getHttpServer(), victim.email, {
      'x-forwarded-for': '198.51.100.9',
    }).expect(200);
    const flood = await requestCode(app.getHttpServer(), victim.email, {
      'x-forwarded-for': '198.51.100.9',
    });
    const owner = await requestCode(app.getHttpServer(), victim.email, {
      'x-forwarded-for': '203.0.113.50',
    });

    expect(flood.status).toBe(429);
    expect(owner.status).toBe(200);
  });

  it('still sends codes to other addresses', async () => {
    const other = await gym.login('reception');

    await requestCode(app.getHttpServer(), other.email, {
      'x-forwarded-for': '203.0.113.4',
    }).expect(200);
  });
});
