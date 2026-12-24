import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { escapeIdentifier, escapeLiteral } from 'pg';
import type { Database } from '../client';

export interface ApiLogin {
  user: string;
  password: string;
}

const PROTECTED_ROLES = new Set(['gym_app', 'readonly']);
const PRINTABLE_ASCII = /^[\x20-\x7e]+$/;
const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;
const SCRAM_ITERATIONS = 4096;

type ExistingRole = {
  privileged: boolean;
  ownsObjects: boolean;
  otherMemberships: number;
};

export function apiLoginFrom(connectionString: string): ApiLogin {
  const url = new URL(connectionString);
  const user = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  if (!user || !password) {
    throw new Error('API_DATABASE_URL must contain a user name and a password.');
  }
  if (!ROLE_NAME.test(user)) {
    throw new Error(
      'The API database user must be lowercase letters, digits or underscores, at most 63 characters.',
    );
  }
  if (!PRINTABLE_ASCII.test(password)) {
    throw new Error('The API database password must use printable ASCII characters only.');
  }
  return { user, password };
}

export function scramSha256Verifier(password: string, salt = randomBytes(16)): string {
  const saltedPassword = pbkdf2Sync(password, salt, SCRAM_ITERATIONS, 32, 'sha256');
  const clientKey = createHmac('sha256', saltedPassword).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest('base64');
  const serverKey = createHmac('sha256', saltedPassword).update('Server Key').digest('base64');
  return `SCRAM-SHA-256$${SCRAM_ITERATIONS}:${salt.toString('base64')}$${storedKey}:${serverKey}`;
}

export async function ensureApiLogin(
  db: Database,
  login: ApiLogin,
  ownerUser: string,
): Promise<'created' | 'updated'> {
  if (!ROLE_NAME.test(login.user)) {
    throw new Error(`Refusing "${login.user}": not a valid API login name.`);
  }
  if (PROTECTED_ROLES.has(login.user) || login.user.startsWith('pg_') || login.user === ownerUser) {
    throw new Error(`Refusing to use "${login.user}" as the API login: it is a protected role.`);
  }
  const role = escapeIdentifier(login.user);
  const attributes = `login nosuperuser nocreatedb nocreaterole noreplication nobypassrls inherit`;
  const password = escapeLiteral(scramSha256Verifier(login.password));

  return db.transaction(async (tx) => {
    const found = await tx.execute<ExistingRole>(sql`
      select
        (r.rolsuper or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolbypassrls) as privileged,
        (exists (select 1 from pg_catalog.pg_class c where c.relowner = r.oid)
          or exists (select 1 from pg_catalog.pg_namespace n where n.nspowner = r.oid)
          or exists (select 1 from pg_catalog.pg_database d where d.datdba = r.oid)) as "ownsObjects",
        (select count(*)::int from pg_catalog.pg_auth_members m
          join pg_catalog.pg_roles g on g.oid = m.roleid
          where m.member = r.oid and g.rolname <> 'gym_app') as "otherMemberships"
      from pg_catalog.pg_roles r
      where r.rolname = ${login.user}
    `);
    const existing = found.rows[0];
    if (
      existing &&
      (existing.privileged || existing.ownsObjects || existing.otherMemberships > 0)
    ) {
      throw new Error(
        `Refusing to change "${login.user}": it has admin rights, owns objects or belongs to other roles.`,
      );
    }

    const verb = existing ? 'alter' : 'create';
    await runWithoutLeaking(
      tx,
      `${verb} role ${role} with ${attributes} password ${password}`,
      `${verb} the API login "${login.user}"`,
    );
    await runWithoutLeaking(tx, `grant gym_app to ${role}`, `grant gym_app to "${login.user}"`);
    return existing ? 'updated' : 'created';
  });
}

async function runWithoutLeaking(
  tx: Pick<Database, 'execute'>,
  statement: string,
  description: string,
): Promise<void> {
  const failedWith = await tx.execute(sql.raw(statement)).then(
    () => null,
    (error: unknown) => sqlStateOf(error),
  );
  if (failedWith !== null) {
    throw new Error(`Could not ${description} (SQLSTATE ${failedWith}).`);
  }
}

function sqlStateOf(error: unknown): string {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  const code = (cause as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'unknown';
}
