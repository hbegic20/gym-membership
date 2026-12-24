import type { Database } from '@gym/db';
import { sql } from 'drizzle-orm';

type LoginRights = {
  user: string;
  privileged: boolean;
  ownsPayments: boolean;
  canChangePayments: boolean;
};

export async function assertRestrictedLogin(db: Database): Promise<void> {
  const result = await db.execute<LoginRights>(sql`
    select
      current_user as "user",
      (r.rolsuper or r.rolbypassrls) as privileged,
      exists (
        select 1 from pg_catalog.pg_tables t
        where t.schemaname = 'public' and t.tablename = 'payments' and t.tableowner = current_user
      ) as "ownsPayments",
      (has_table_privilege('public.payments', 'UPDATE')
        or has_table_privilege('public.payments', 'DELETE')
        or has_table_privilege('public.payments', 'TRUNCATE')) as "canChangePayments"
    from pg_catalog.pg_roles r
    where r.rolname = current_user
  `);
  const rights = result.rows[0];
  if (!rights || rights.privileged || rights.ownsPayments || rights.canChangePayments) {
    throw new Error(
      `Refusing to start: the database login "${rights?.user ?? 'unknown'}" can change payments. API_DATABASE_URL must be a gym_app login (ADR 0005).`,
    );
  }
}
