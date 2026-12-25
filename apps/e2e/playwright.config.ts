import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import { API_URL, WEB_URL } from './support/urls';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const UNLIMITED = '100000';

const apiEnv = {
  NODE_ENV: 'test',
  PORT: '4000',
  APP_URL: WEB_URL,
  API_DATABASE_URL:
    process.env.API_DATABASE_URL ?? 'postgresql://gym_api:gym_api@localhost:5432/gym_membership',
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? randomBytes(32).toString('base64'),
  BETTER_AUTH_URL: API_URL,
  QR_SECRET_KEY: process.env.QR_SECRET_KEY ?? randomBytes(32).toString('base64'),
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  EMAIL_FROM: 'Članarina <no-reply@example.com>',
  LOG_LEVEL: 'warn',
  RATE_LIMIT_PER_MINUTE: UNLIMITED,
  AUTH_CODE_REQUESTS_PER_10_MINUTES: UNLIMITED,
  AUTH_SIGN_INS_PER_10_MINUTES: UNLIMITED,
  AUTH_CODES_PER_EMAIL_PER_HOUR: UNLIMITED,
  AUTH_CODES_PER_EMAIL_AND_CLIENT_PER_HOUR: UNLIMITED,
};

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  ...(process.env.CI ? { workers: 2 } : {}),
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } },
      dependencies: ['setup'],
    },
    {
      name: 'phone',
      use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 740 }, hasTouch: true },
      dependencies: ['setup'],
    },
  ],
  webServer: [
    {
      command: 'node --enable-source-maps apps/api/dist/main.js',
      cwd: REPO_ROOT,
      url: `${API_URL}/api/v1/health/ready`,
      env: apiEnv,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @gym/web start',
      cwd: REPO_ROOT,
      url: `${WEB_URL}/login`,
      env: { API_URL },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
