import type { Transaction } from '@gym/db';
import type { Checkin, EntryMember, Member, Membership } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { AuditLog } from '../../audit/audit-log';
import { MembersRepository } from '../members/members.repository';
import { CheckinsRepository, type NewCheckin, type ScanClock } from './checkins.repository';
import { memberStatusFrom, type EntryEvaluation } from './checkins.service';

export type EntryRecord = Omit<
  NewCheckin,
  'membershipId' | 'result' | 'reason' | 'visitsLeftAfter'
>;

export function entryMember({ id, memberNumber, name, photoUrl, status }: Member): EntryMember {
  return { id, memberNumber, name, photoUrl, status };
}

@Injectable()
export class EntryRecorder {
  constructor(
    @Inject(CheckinsRepository) private readonly checkins: CheckinsRepository,
    @Inject(MembersRepository) private readonly members: MembersRepository,
    @Inject(AuditLog) private readonly audit: AuditLog,
  ) {}

  async record(
    tx: Transaction,
    { decision, visit, moves }: EntryEvaluation,
    entry: EntryRecord,
  ): Promise<Checkin> {
    if (decision.result === 'repeat') {
      throw new Error('A repeated entry is never stored.');
    }
    for (const move of moves) {
      await this.changeMembership(tx, move.membershipId, 'corrected', () =>
        this.checkins.movePack(tx, move),
      );
    }
    if (visit) {
      const used = await this.changeMembership(tx, visit.membershipId, 'visit_used', () =>
        this.checkins.useVisit(tx, visit.membershipId),
      );
      if (used.visitsLeft !== visit.visitsLeftAfter) {
        throw new Error(`Membership ${used.id} has other visits left than the rules expected.`);
      }
    }
    const checkin = await this.checkins.insertCheckin(tx, {
      ...entry,
      membershipId: visit?.membershipId ?? null,
      result: decision.result,
      reason: decision.reason,
      visitsLeftAfter: visit?.visitsLeftAfter ?? null,
    });
    await this.audit.record(tx, {
      action: 'create',
      entity: 'checkin',
      entityId: checkin.id,
      before: null,
      after: entry.overrideReason ? { ...checkin, overrideReason: entry.overrideReason } : checkin,
    });
    return checkin;
  }

  async refreshStatus(tx: Transaction, member: Member, clock: ScanClock): Promise<Member> {
    const status = memberStatusFrom({
      at: clock.now,
      today: clock.today,
      graceDays: clock.graceDays,
      memberships: await this.checkins.memberships(tx, member.id),
    });
    if (status === member.status) {
      return member;
    }
    const updated = await this.members.setStatus(tx, member.id, status);
    await this.audit.record(tx, {
      action: 'update',
      entity: 'member',
      entityId: member.id,
      before: member,
      after: updated,
    });
    return updated;
  }

  private async changeMembership(
    tx: Transaction,
    id: string,
    change: 'corrected' | 'visit_used',
    write: () => Promise<Membership>,
  ): Promise<Membership> {
    const before = await this.checkins.findMembership(tx, id);
    const after = await write();
    await this.checkins.recordHistory(tx, after, change);
    await this.audit.record(tx, {
      action: 'update',
      entity: 'membership',
      entityId: id,
      before,
      after,
    });
    return after;
  }
}
