import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { requestCode, signIn } from './auth-helpers';
import { startApp, testConfig } from './test-app';
import { createTestGym, type TestGym } from './test-gym';

let app: NestExpressApplication;
let gym: TestGym;

beforeAll(async () => {
  app = await startApp(
    testConfig({ AUTH_CODE_REQUESTS_PER_10_MINUTES: '3', AUTH_SIGN_INS_PER_10_MINUTES: '3' }),
  );
  gym = await createTestGym();
});

afterAll(async () => {
  await app.close();
});

describe('login rate limits without a trusted proxy', () => {
  it('limits code requests per client, and forged IP headers do not reset the count', async () => {
    const emails = await Promise.all([1, 2, 3, 4].map(() => gym.login('reception')));
    const forged = (index: number) => ({
      'x-gym-client-ip': `198.51.100.${index}`,
      'x-forwarded-for': `203.0.113.${index}`,
    });

    for (const [index, login] of emails.slice(0, 3).entries()) {
      await requestCode(app.getHttpServer(), login.email, forged(index)).expect(200);
    }
    const fourth = await requestCode(app.getHttpServer(), emails[3]?.email ?? '', forged(9));

    expect(fourth.status).toBe(429);
  });

  it('limits sign-in attempts per client', async () => {
    const login = await gym.login('reception');
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      statuses.push((await signIn(app.getHttpServer(), login.email, '000000')).status);
    }

    expect(statuses[3]).toBe(429);
  });
});
