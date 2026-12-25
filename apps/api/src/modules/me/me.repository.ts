import { organizations, users, type Database, type Transaction } from '@gym/db';
import type { Locale, Me } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, type SQL } from 'drizzle-orm';
import { RequestContext } from '../../context/request-context';
import { DATABASE } from '../../database/database.module';

const userColumns = {
  id: users.id,
  name: users.name,
  email: users.email,
  role: users.role,
  locale: users.locale,
};

type MeUser = Me['user'];

@Injectable()
export class MeRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async find(): Promise<Me | null> {
    const userId = this.context.userId;
    if (!userId) {
      return null;
    }
    const [row] = await this.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        locale: users.locale,
        gymId: organizations.id,
        gymName: organizations.name,
        gymSlug: organizations.slug,
      })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .where(and(eq(users.orgId, this.context.orgId), eq(users.id, userId)))
      .limit(1);
    if (!row) {
      return null;
    }
    return {
      user: { id: row.id, name: row.name, email: row.email, role: row.role, locale: row.locale },
      gym: { id: row.gymId, name: row.gymName, slug: row.gymSlug },
    };
  }

  async findUserForUpdate(tx: Transaction): Promise<MeUser | null> {
    const [row] = await tx
      .select(userColumns)
      .from(users)
      .where(this.signedInUser())
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async setLocale(tx: Transaction, locale: Locale): Promise<MeUser> {
    const [row] = await tx
      .update(users)
      .set({ locale })
      .where(this.signedInUser())
      .returning(userColumns);
    if (!row) {
      throw new Error('Updating the locked signed-in user changed no row.');
    }
    return row;
  }

  private signedInUser(): SQL | undefined {
    const userId = this.context.userId;
    if (!userId) {
      throw new Error('Changing my account needs a signed-in user in the request context.');
    }
    return and(eq(users.orgId, this.context.orgId), eq(users.id, userId));
  }
}
