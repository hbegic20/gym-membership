import { organizations, users, type Database } from '@gym/db';
import type { Me } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { RequestContext } from '../../context/request-context';
import { DATABASE } from '../../database/database.module';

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
}
