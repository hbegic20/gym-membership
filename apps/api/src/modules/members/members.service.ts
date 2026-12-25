import type { Database } from '@gym/db';
import {
  idSchema,
  type CreateMemberInput,
  type Member,
  type MemberList,
  type MemberListQuery,
  type UpdateMemberInput,
} from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditLog } from '../../audit/audit-log';
import { DATABASE } from '../../database/database.module';
import { AppError } from '../../errors/app-error';
import { decodeCursor, encodeCursor } from '../../validation/cursor';
import { MembersRepository } from './members.repository';

const memberCursorSchema = z.strictObject({ afterId: idSchema });

function memberNotFound(): AppError {
  return new AppError('MEMBER_NOT_FOUND', 404, 'This member does not exist.');
}

function changedFields(member: Member, changes: UpdateMemberInput): UpdateMemberInput {
  return Object.fromEntries(
    Object.entries(changes).filter(([field, value]) => member[field as keyof Member] !== value),
  );
}

@Injectable()
export class MembersService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembersRepository) private readonly members: MembersRepository,
    @Inject(AuditLog) private readonly audit: AuditLog,
  ) {}

  async list({ cursor, ...filters }: MemberListQuery): Promise<MemberList> {
    const afterId = cursor ? decodeCursor(cursor, memberCursorSchema).afterId : undefined;
    const page = await this.members.list({ ...filters, afterId });
    return {
      items: page.items,
      nextCursor: page.nextAfterId ? encodeCursor({ afterId: page.nextAfterId }) : null,
    };
  }

  async get(id: string): Promise<Member> {
    const member = await this.members.find(id);
    if (!member) {
      throw memberNotFound();
    }
    return member;
  }

  async create(input: CreateMemberInput): Promise<Member> {
    return this.db.transaction(async (tx) => {
      const memberNumber = await this.members.nextMemberNumber(tx);
      const member = await this.members.insert(tx, { ...input, memberNumber, status: 'pending' });
      await this.audit.record(tx, {
        action: 'create',
        entity: 'member',
        entityId: member.id,
        before: null,
        after: member,
      });
      return member;
    });
  }

  async update(id: string, changes: UpdateMemberInput): Promise<Member> {
    return this.db.transaction(async (tx) => {
      const member = await this.members.findForUpdate(tx, id);
      if (!member) {
        throw memberNotFound();
      }
      const changed = changedFields(member, changes);
      if (Object.keys(changed).length === 0) {
        return member;
      }
      const updated = await this.members.update(tx, id, changed);
      await this.audit.record(tx, {
        action: 'update',
        entity: 'member',
        entityId: id,
        before: member,
        after: updated,
      });
      return updated;
    });
  }
}
