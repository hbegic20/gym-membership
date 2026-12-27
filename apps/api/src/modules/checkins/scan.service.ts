import type { Database, Transaction } from '@gym/db';
import {
  memberStatusOn,
  parseScanCode,
  type Checkin,
  type EntryMember,
  type EntryResult,
  type Member,
  type Membership,
  type ScanCheckinInput,
} from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { AuditLog } from '../../audit/audit-log';
import { RequestContext } from '../../context/request-context';
import { QrSecretCipher } from '../../crypto/qr-secret-cipher';
import { DATABASE } from '../../database/database.module';
import { AppError } from '../../errors/app-error';
import { MembersRepository } from '../members/members.repository';
import {
  CheckinsRepository,
  type ScanClock,
  type ScannedCredentialRow,
  type StoredCheckin,
} from './checkins.repository';
import { CheckinService, type EntryEvaluation } from './checkins.service';
import { checkCode, type ScannedCode } from './code-check';

const UNKNOWN_CODE: EntryResult = {
  decision: { result: 'denied', reason: null },
  checkin: null,
  repeatOf: null,
  member: null,
  membership: null,
};

function entryMember({ id, memberNumber, name, photoUrl, status }: Member): EntryMember {
  return { id, memberNumber, name, photoUrl, status };
}

@Injectable()
export class ScanService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CheckinsRepository) private readonly checkins: CheckinsRepository,
    @Inject(MembersRepository) private readonly members: MembersRepository,
    @Inject(CheckinService) private readonly rules: CheckinService,
    @Inject(QrSecretCipher) private readonly cipher: QrSecretCipher,
    @Inject(AuditLog) private readonly audit: AuditLog,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async scan(input: ScanCheckinInput): Promise<EntryResult> {
    const scanned = parseScanCode(input.code);
    if (scanned.kind === 'invalid') {
      return UNKNOWN_CODE;
    }
    return this.db.transaction(async (tx) => {
      const credential = await this.checkins.findCredential(tx, scanned);
      if (!credential) {
        return UNKNOWN_CODE;
      }
      const member = await this.members.findForUpdate(tx, credential.memberId);
      if (!member) {
        throw new Error(`Credential ${credential.id} points at a member that does not exist.`);
      }
      const earlier = await this.checkins.findByIdempotencyKey(tx, input.idempotencyKey);
      if (earlier) {
        return this.replay(tx, earlier, credential, member);
      }
      const clock = await this.checkins.clock(tx);
      const scannedCode: ScannedCode =
        scanned.kind === 'qr' ? { kind: 'qr', code: scanned.code } : { kind: 'static' };
      const code = await checkCode(
        { blocked: credential.blocked, readSecret: () => this.qrSecretOf(credential) },
        scannedCode,
        clock.now,
      );
      const nearest = await this.checkins.nearestAdmitted(tx, member.id, clock.now);
      const evaluation = this.rules.evaluate({
        at: clock.now,
        today: clock.today,
        graceDays: clock.graceDays,
        code,
        nearestAdmittedAt: nearest ? new Date(nearest.at) : null,
        memberships: await this.checkins.memberships(tx, member.id),
        override: false,
      });
      if (evaluation.decision.result === 'repeat') {
        return {
          decision: evaluation.decision,
          checkin: null,
          repeatOf: nearest,
          member: entryMember(member),
          membership: await this.checkins.entryMembership(tx, member.id, clock.today),
        };
      }
      const checkin = await this.admit(tx, evaluation, credential, member, input.idempotencyKey);
      return {
        decision: evaluation.decision,
        checkin,
        repeatOf: null,
        member: entryMember(await this.refreshStatus(tx, member, clock)),
        membership: await this.checkins.entryMembership(tx, member.id, clock.today),
      };
    });
  }

  private async admit(
    tx: Transaction,
    { decision, visit, moves }: EntryEvaluation,
    credential: ScannedCredentialRow,
    member: Member,
    idempotencyKey: string,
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
      memberId: member.id,
      membershipId: visit?.membershipId ?? null,
      credentialId: credential.id,
      method: credential.type,
      result: decision.result,
      reason: decision.reason,
      visitsLeftAfter: visit?.visitsLeftAfter ?? null,
      idempotencyKey,
    });
    await this.audit.record(tx, {
      action: 'create',
      entity: 'checkin',
      entityId: checkin.id,
      before: null,
      after: checkin,
    });
    return checkin;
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

  private async replay(
    tx: Transaction,
    earlier: StoredCheckin,
    credential: ScannedCredentialRow,
    member: Member,
  ): Promise<EntryResult> {
    if (earlier.memberId !== member.id || earlier.credentialId !== credential.id) {
      throw new AppError(
        'IDEMPOTENCY_KEY_REUSED',
        409,
        'This idempotency key was already used for another scan.',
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
      ),
    };
  }

  private async refreshStatus(tx: Transaction, member: Member, clock: ScanClock): Promise<Member> {
    const latest = await this.checkins.latestMembership(tx, member.id);
    const status = memberStatusOn({ today: clock.today, graceDays: clock.graceDays, latest });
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

  private qrSecretOf(credential: ScannedCredentialRow): Uint8Array {
    if (!credential.qrSecret) {
      throw new Error(`QR credential ${credential.id} has no secret.`);
    }
    return this.cipher.decrypt(credential.qrSecret, {
      orgId: this.context.orgId,
      credentialId: credential.id,
    });
  }
}
