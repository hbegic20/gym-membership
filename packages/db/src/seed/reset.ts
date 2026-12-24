import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { sql } from 'drizzle-orm';
import { parse } from 'pg-connection-string';
import { createDatabase } from '../client';
import { migrateDatabase } from '../migrate';
import { resolveSeedTargets, runSeed } from './cli';

async function confirmWipe(databaseName: string): Promise<boolean> {
  if (process.argv.includes('--yes')) {
    return true;
  }
  if (!stdin.isTTY) {
    console.error('Refusing to reset without a terminal. Run it yourself, or pass --yes.');
    return false;
  }
  const prompt = createInterface({ input: stdin, output: stdout });
  try {
    const answer = await prompt.question(
      `This deletes ALL data in "${databaseName}". Type the database name to continue: `,
    );
    return answer.trim() === databaseName;
  } finally {
    prompt.close();
  }
}

async function resetLocalDatabase(): Promise<void> {
  const targets = resolveSeedTargets();
  const databaseName = parse(targets.connectionString).database ?? '';
  if (!(await confirmWipe(databaseName))) {
    console.log('Nothing was changed.');
    process.exitCode = 1;
    return;
  }

  const { db, close } = createDatabase(targets.connectionString, { maxConnections: 1 });
  try {
    await db.execute(sql`drop schema if exists drizzle cascade`);
    await db.execute(sql`drop schema public cascade`);
    await db.execute(sql`create schema public`);
    const readonly = await db.execute(
      sql`select 1 from pg_catalog.pg_roles where rolname = 'readonly'`,
    );
    if (readonly.rows.length > 0) {
      await db.execute(sql`grant usage on schema public to readonly`);
      await db.execute(
        sql`alter default privileges in schema public grant select on tables to readonly`,
      );
    }
  } finally {
    await close();
  }
  console.log(`Dropped the schema of "${databaseName}".`);
  await migrateDatabase(targets.connectionString);
  console.log('Applied all migrations.');
  await runSeed(targets);
}

resetLocalDatabase().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
