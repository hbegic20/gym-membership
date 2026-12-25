import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeEmailSender } from './fake-email-sender';
import { startApp, testConfig } from './test-app';
import { createTestGym } from './test-gym';

const APP_ORIGIN = 'https://app.gym.example';
const inbox = new FakeEmailSender();
let app: NestExpressApplication;

beforeAll(async () => {
  app = await startApp(
    testConfig({
      NODE_ENV: 'production',
      APP_URL: APP_ORIGIN,
      BETTER_AUTH_URL: 'https://api.gym.example',
      QR_SECRET_KEY: randomBytes(32).toString('base64'),
    }),
    inbox,
  );
});

afterAll(async () => {
  await app.close();
});

describe('production mode', () => {
  it('does not serve the API docs', async () => {
    await request(app.getHttpServer()).get('/api/docs').expect(404);
    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
  });

  it('sets a Secure, __Secure- prefixed session cookie', async () => {
    const gym = await createTestGym();
    const login = await gym.login('owner');
    await request(app.getHttpServer())
      .post('/api/auth/email-otp/send-verification-otp')
      .set('Origin', APP_ORIGIN)
      .send({ email: login.email, type: 'sign-in' })
      .expect(200);

    const response = await request(app.getHttpServer())
      .post('/api/auth/sign-in/email-otp')
      .set('Origin', APP_ORIGIN)
      .send({ email: login.email, otp: await inbox.codeFor(login.email) })
      .expect(200);
    const cookies = response.headers['set-cookie'] as unknown as string[];
    const session = cookies.find((cookie) => cookie.includes('gym.session_token='));

    expect(session).toMatch(/^__Secure-gym\.session_token=/);
    expect(session).toMatch(/; Secure/i);
    expect(session).toMatch(/HttpOnly/i);
  });
});
