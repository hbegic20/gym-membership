import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

const localEnvFile = new URL('../../.env', import.meta.url);
if (!process.env.DATABASE_URL && existsSync(localEnvFile)) {
  process.loadEnvFile(localEnvFile);
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  casing: 'snake_case',
  strict: true,
  verbose: true,
  dbCredentials: {
    url: process.env.DATABASE_URL ?? '',
  },
});
