import { existsSync } from 'node:fs';
import type { Database } from '@gym/db';
import { createApp } from './app';
import { loadConfig } from './config/config';
import { DATABASE } from './database/database.module';
import { assertRestrictedLogin } from './database/restricted-login';

const localEnvFile = new URL('../../../.env', import.meta.url);
if (process.env.NODE_ENV !== 'production' && existsSync(localEnvFile)) {
  process.loadEnvFile(localEnvFile);
}

const config = loadConfig();
const app = await createApp(config);
await assertRestrictedLogin(app.get<Database>(DATABASE));
await app.listen(config.port);
