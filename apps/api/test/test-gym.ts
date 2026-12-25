import { randomUUID } from 'node:crypto';
import { createDatabase, organizations, users } from '@gym/db';
import type { Locale, UserRole } from '@gym/shared';
import { inject } from 'vitest';

let sequence = 0;

export interface TestGym {
  id: string;
  slug: string;
  login: (role: UserRole, locale?: Locale) => Promise<{ id: string; email: string }>;
}

export async function createTestGym(name = 'Test Gym'): Promise<TestGym> {
  const { db, close } = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 1 });
  try {
    const slug = `gym-${randomUUID().replaceAll('-', '').slice(0, 16)}`;
    const [gym] = await db.insert(organizations).values({ slug, name }).returning();
    if (!gym) {
      throw new Error('Gym was not created');
    }
    return {
      id: gym.id,
      slug,
      login: async (role, locale = 'bs') => {
        const login = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 1 });
        try {
          const email = `${role}-${slug}-${(sequence++).toString(36)}@example.com`;
          const [user] = await login.db
            .insert(users)
            .values({ orgId: gym.id, name: `Test ${role}`, email, role, locale })
            .returning();
          if (!user) {
            throw new Error('User was not created');
          }
          return { id: user.id, email };
        } finally {
          await login.close();
        }
      },
    };
  } finally {
    await close();
  }
}
