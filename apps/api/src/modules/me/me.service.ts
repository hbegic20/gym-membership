import type { Database } from '@gym/db';
import type { Me, UpdateMeInput } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { AuditLog } from '../../audit/audit-log';
import { DATABASE } from '../../database/database.module';
import { AppError } from '../../errors/app-error';
import { MeRepository } from './me.repository';

function auditedUser({ id, role, locale }: Me['user']) {
  return { id, role, locale };
}

function signInFirst(): AppError {
  return new AppError('UNAUTHENTICATED', 401, 'Sign in first.');
}

@Injectable()
export class MeService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MeRepository) private readonly me: MeRepository,
    @Inject(AuditLog) private readonly audit: AuditLog,
  ) {}

  async get(): Promise<Me> {
    const me = await this.me.find();
    if (!me) {
      throw signInFirst();
    }
    return me;
  }

  async update(changes: UpdateMeInput): Promise<Me> {
    await this.db.transaction(async (tx) => {
      const user = await this.me.findUserForUpdate(tx);
      if (!user) {
        throw signInFirst();
      }
      if (user.locale === changes.locale) {
        return;
      }
      const updated = await this.me.setLocale(tx, changes.locale);
      await this.audit.record(tx, {
        action: 'update',
        entity: 'user',
        entityId: user.id,
        before: auditedUser(user),
        after: auditedUser(updated),
      });
    });
    return this.get();
  }
}
