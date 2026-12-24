import { createDatabase } from '@gym/db';
import { describe, expect, inject, it } from 'vitest';
import { assertRestrictedLogin } from '../src/database/restricted-login';

async function check(connectionString: string): Promise<void> {
  const { db, close } = createDatabase(connectionString, { maxConnections: 1 });
  try {
    await assertRestrictedLogin(db);
  } finally {
    await close();
  }
}

describe('assertRestrictedLogin', () => {
  it('accepts the gym_app login', async () => {
    await expect(check(inject('apiDatabaseUrl'))).resolves.toBeUndefined();
  });

  it('refuses the owner login, which could change payments', async () => {
    await expect(check(inject('ownerDatabaseUrl'))).rejects.toThrow('can change payments');
  });
});
