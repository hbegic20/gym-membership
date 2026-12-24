import { existsSync } from 'node:fs';
import { parse } from 'pg-connection-string';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function loadLocalEnv(): void {
  const localEnvFile = new URL('../../../.env', import.meta.url);
  if (!process.env.DATABASE_URL && existsSync(localEnvFile)) {
    process.loadEnvFile(localEnvFile);
  }
}

export function isLocalDatabaseUrl(connectionString: string): boolean {
  try {
    const target = parse(connectionString);
    return Boolean(target.host && LOCAL_HOSTS.has(target.host)) && !('hostaddr' in target);
  } catch {
    return false;
  }
}

export function requireLocalDatabaseUrl(name = 'DATABASE_URL'): string {
  const connectionString = process.env[name];
  if (!connectionString) {
    throw new Error(`${name} is not set. Copy .env.example to .env and run pnpm services:up.`);
  }
  if (!isLocalDatabaseUrl(connectionString)) {
    throw new Error(
      `Refusing to run: ${name} does not point at a database on localhost. This command is for local databases only.`,
    );
  }
  return connectionString;
}
