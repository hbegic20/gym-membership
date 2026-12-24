import type { NestExpressApplication } from '@nestjs/platform-express';
import { inject } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type AppConfig } from '../src/config/config';
import { TestRoutesModule } from './test-routes.module';

export const APP_URL = 'http://localhost:3000';

export function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    API_DATABASE_URL: inject('apiDatabaseUrl'),
    APP_URL,
    RATE_LIMIT_PER_MINUTE: '1000',
    ...overrides,
  });
}

export async function startApp(config: AppConfig): Promise<NestExpressApplication> {
  const app = await createApp(config, { featureModules: [TestRoutesModule] });
  await app.init();
  return app;
}
