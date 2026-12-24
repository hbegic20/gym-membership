import { calendarToday } from '@gym/shared';
import { parse } from 'pg-connection-string';
import { createDatabase } from '../client';
import { loadLocalEnv, requireLocalDatabaseUrl } from '../local-env';
import { apiLoginFrom, ensureApiLogin, type ApiLogin } from './api-login';
import { seedDemoGym, type SeedSummary } from './demo-gym';

export interface SeedTargets {
  connectionString: string;
  apiLogin: ApiLogin | null;
}

export function resolveSeedTargets(): SeedTargets {
  loadLocalEnv();
  const connectionString = requireLocalDatabaseUrl();
  const apiLogin = process.env.API_DATABASE_URL
    ? apiLoginFrom(requireLocalDatabaseUrl('API_DATABASE_URL'))
    : null;
  return { connectionString, apiLogin };
}

export async function runSeed(targets: SeedTargets = resolveSeedTargets()): Promise<void> {
  const { connectionString, apiLogin } = targets;
  const { db, close } = createDatabase(connectionString, { maxConnections: 1 });
  try {
    if (apiLogin) {
      const result = await ensureApiLogin(db, apiLogin, parse(connectionString).user ?? '');
      console.log(`API database login "${apiLogin.user}" ${result} (member of gym_app).`);
    } else {
      console.log('API_DATABASE_URL is not set: skipped creating the API database login.');
    }
    printSummary(await seedDemoGym(db, { today: calendarToday() }));
  } finally {
    await close();
  }
}

function printSummary(summary: SeedSummary): void {
  if (summary.skipped) {
    console.log(
      `Gym "${summary.slug}" already exists, nothing seeded. Run pnpm --filter db reset to start over.`,
    );
    return;
  }
  const statuses = Object.entries(summary.byStatus)
    .map(([status, count]) => `${status} ${count}`)
    .join(', ');
  console.log(
    `Seeded gym "${summary.slug}": ${summary.members} members (${statuses}), ${summary.payments} payments.`,
  );
  console.log(
    `Staff logins: ${summary.staffLogins.join(', ')} (sign in with an email code; read it in Mailpit).`,
  );
}
