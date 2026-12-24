import { migrateDatabase } from '@gym/db';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import type { TestProject } from 'vitest/node';

const POSTGRES_IMAGE =
  'postgres:17.12-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325';
const API_LOGIN = { user: 'gym_api_test', password: 'gym_api_test' };

declare module 'vitest' {
  export interface ProvidedContext {
    ownerDatabaseUrl: string;
    apiDatabaseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE)
    .withDatabase('gym_membership_test')
    .withEnvironment({ TZ: 'UTC' })
    .start();
  const ownerDatabaseUrl = container.getConnectionUri();
  await migrateDatabase(ownerDatabaseUrl);

  const owner = new pg.Client({ connectionString: ownerDatabaseUrl });
  await owner.connect();
  await owner.query(
    `create role ${API_LOGIN.user} with login password '${API_LOGIN.password}' in role gym_app`,
  );
  await owner.end();

  const apiDatabaseUrl = new URL(ownerDatabaseUrl);
  apiDatabaseUrl.username = API_LOGIN.user;
  apiDatabaseUrl.password = API_LOGIN.password;

  project.provide('ownerDatabaseUrl', ownerDatabaseUrl);
  project.provide('apiDatabaseUrl', apiDatabaseUrl.toString());

  return async () => {
    await container.stop();
  };
}
