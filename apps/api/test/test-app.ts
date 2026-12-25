import type { NestExpressApplication } from '@nestjs/platform-express';
import { inject } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type AppConfig } from '../src/config/config';
import type { EmailSender } from '../src/email/email-sender';
import { FakeEmailSender } from './fake-email-sender';
import { TestRoutesModule } from './test-routes.module';

export const APP_URL = 'http://localhost:3000';

export function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    API_DATABASE_URL: inject('apiDatabaseUrl'),
    APP_URL,
    RATE_LIMIT_PER_MINUTE: '1000',
    BETTER_AUTH_SECRET: 'integration-test-secret-at-least-32-chars',
    BETTER_AUTH_URL: 'http://localhost:4000',
    QR_SECRET_KEY: Buffer.alloc(32, 7).toString('base64'),
    SMTP_HOST: 'localhost',
    SMTP_PORT: '1025',
    EMAIL_FROM: 'Gym <no-reply@example.com>',
    AUTH_CODE_REQUESTS_PER_10_MINUTES: '1000',
    AUTH_SIGN_INS_PER_10_MINUTES: '1000',
    AUTH_CODES_PER_EMAIL_PER_HOUR: '1000',
    AUTH_CODES_PER_EMAIL_AND_CLIENT_PER_HOUR: '1000',
    ...overrides,
  });
}

export async function startApp(
  config: AppConfig,
  emailSender: EmailSender = new FakeEmailSender(),
): Promise<NestExpressApplication> {
  const app = await createApp(config, { featureModules: [TestRoutesModule], emailSender });
  await app.init();
  return app;
}
