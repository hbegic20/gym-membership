import type { Database, Transaction } from '@gym/db';
import type { EntryResult, Member, OverrideCheckinInput } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { RequestContext } from '../../context/request-context';
import { DATABASE } from '../../database/database.module';
import { AppError } from '../../errors/app-error';
import { MembersRepository } from '../members/members.repository';
import {
  CheckinsRepository,
  type OverridableCheckin,
  type StoredCheckin,
} from './checkins.repository';
import { CheckinService } from './checkins.service';
import { entryMember, EntryRecorder } from './entry-recorder';

function notOverridable(message: string): AppError {
  return new AppError('CHECKIN_NOT_OVERRIDABLE', 409, message);
}

@Injectable()
export class OverrideService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CheckinsRepository) private readonly checkins: CheckinsRepository,
    @Inject(MembersRepository) private readonly members: MembersRepository,
    @Inject(CheckinService) private readonly rules: CheckinService,
    @Inject(EntryRecorder) private readonly entries: EntryRecorder,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async override(checkinId: string, input: OverrideCheckinInput): Promise<EntryResult> {
    return this.db.transaction(async (tx) => {
      const original = await this.checkins.findCheckin(tx, checkinId);
      if (!original) {
        throw new AppError('CHECKIN_NOT_FOUND', 404, 'This check-in does not exist.');
      }
      const member = await this.members.findForUpdate(tx, original.memberId);
      if (!member) {
        throw new Error(`Check-in ${original.id} points at a member that does not exist.`);
      }
      const earlier = await this.checkins.findByIdempotencyKey(tx, input.idempotencyKey);
      if (earlier) {
        return this.replay(tx, earlier, original, member);
      }
      const clock = await this.checkins.clock(tx);
      if (original.result !== 'denied') {
        throw notOverridable('Only a denied check-in can be let in anyway.');
      }
      if (original.day !== clock.today) {
        throw notOverridable('Only a check-in denied today can be let in anyway.');
      }
      if (await this.checkins.findOverrideOf(tx, original.id)) {
        throw new AppError(
          'CHECKIN_ALREADY_OVERRIDDEN',
          409,
          'This check-in has already been let in.',
        );
      }
      const nearest = await this.checkins.nearestAdmitted(tx, member.id, clock.now);
      const evaluation = this.rules.evaluate({
        at: clock.now,
        today: clock.today,
        graceDays: clock.graceDays,
        code: 'none',
        nearestAdmittedAt: nearest ? new Date(nearest.at) : null,
        memberships: await this.checkins.memberships(tx, member.id),
        override: true,
      });
      if (evaluation.decision.result === 'repeat') {
        return {
          decision: evaluation.decision,
          checkin: null,
          repeatOf: nearest,
          member: entryMember(member),
          membership: await this.checkins.entryMembership(tx, member.id, clock.today, null),
        };
      }
      const checkin = await this.entries.record(tx, evaluation, {
        memberId: member.id,
        credentialId: original.credentialId,
        deviceId: original.deviceId,
        staffId: this.staffId(),
        method: original.method,
        idempotencyKey: input.idempotencyKey,
        overrideOf: original.id,
        overrideReason: input.reason,
      });
      return {
        decision: evaluation.decision,
        checkin,
        repeatOf: null,
        member: entryMember(await this.entries.refreshStatus(tx, member, clock)),
        membership: await this.checkins.entryMembership(
          tx,
          member.id,
          clock.today,
          evaluation.visit?.membershipId ?? null,
        ),
      };
    });
  }

  private async replay(
    tx: Transaction,
    earlier: StoredCheckin,
    original: OverridableCheckin,
    member: Member,
  ): Promise<EntryResult> {
    if (earlier.overrideOf !== original.id) {
      throw new AppError(
        'IDEMPOTENCY_KEY_REUSED',
        409,
        'This idempotency key was already used for another request.',
      );
    }
    const { credentialId: _credentialId, ...checkin } = earlier;
    return {
      decision: { result: checkin.result, reason: checkin.reason },
      checkin,
      repeatOf: null,
      member: entryMember(member),
      membership: await this.checkins.entryMembership(
        tx,
        member.id,
        (await this.checkins.clock(tx)).today,
        null,
      ),
    };
  }

  private staffId(): string {
    const staffId = this.context.userId;
    if (!staffId) {
      throw new Error('An override needs a signed-in staff member in the request context.');
    }
    return staffId;
  }
}
