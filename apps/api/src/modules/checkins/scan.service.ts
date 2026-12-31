import type { Database, Transaction } from '@gym/db';
import {
  parseScanCode,
  type EntryResult,
  type Member,
  type ScanCheckinInput,
  type ScanCode,
} from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { RequestContext } from '../../context/request-context';
import { QrSecretCipher, UnreadableQrSecretError } from '../../crypto/qr-secret-cipher';
import { DATABASE } from '../../database/database.module';
import { AppError } from '../../errors/app-error';
import { MembersRepository } from '../members/members.repository';
import {
  CheckinsRepository,
  type ScannedCredentialRow,
  type StoredCheckin,
} from './checkins.repository';
import { CheckinService } from './checkins.service';
import { checkCode, type ScannedCode } from './code-check';
import { entryMember, EntryRecorder } from './entry-recorder';
import { UnknownCodeLimit } from './unknown-code-limit';

export type ReadableScanCode = Exclude<ScanCode, { kind: 'invalid' }>;

export const UNKNOWN_CODE: EntryResult = Object.freeze({
  decision: Object.freeze({ result: 'denied' as const, reason: null }),
  checkin: null,
  repeatOf: null,
  member: null,
  membership: null,
});

@Injectable()
export class ScanService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CheckinsRepository) private readonly checkins: CheckinsRepository,
    @Inject(MembersRepository) private readonly members: MembersRepository,
    @Inject(CheckinService) private readonly rules: CheckinService,
    @Inject(QrSecretCipher) private readonly cipher: QrSecretCipher,
    @Inject(EntryRecorder) private readonly entries: EntryRecorder,
    @Inject(RequestContext) private readonly context: RequestContext,
    @Inject(UnknownCodeLimit) private readonly unknownCodes: UnknownCodeLimit,
  ) {}

  async scan(input: ScanCheckinInput): Promise<EntryResult> {
    const deviceId = this.deviceId();
    if (!this.unknownCodes.mayScan(deviceId)) {
      throw new AppError('RATE_LIMITED', 429, 'Too many unknown codes from this device.');
    }
    const scanned = parseScanCode(input.code);
    const result =
      scanned.kind === 'invalid'
        ? UNKNOWN_CODE
        : await this.db.transaction((tx) => this.scanIn(tx, scanned, input.idempotencyKey, null));
    if (result === UNKNOWN_CODE) {
      this.unknownCodes.recordUnknown(deviceId);
    }
    return result;
  }

  async scanIn(
    tx: Transaction,
    scanned: ReadableScanCode,
    idempotencyKey: string,
    scannedAt: Date | null,
  ): Promise<EntryResult> {
    const deviceId = this.deviceId();
    const found = await this.checkins.findCredential(tx, scanned);
    if (!found) {
      return UNKNOWN_CODE;
    }
    const member = await this.members.findForUpdate(tx, found.memberId);
    if (!member) {
      throw new Error(`Credential ${found.id} points at a member that does not exist.`);
    }
    const credential = await this.checkins.credentialById(tx, found.id);
    if (!credential || credential.memberId !== member.id) {
      throw new Error(`Credential ${found.id} changed member while it was being scanned.`);
    }
    const earlier = await this.checkins.findByIdempotencyKey(tx, idempotencyKey);
    if (earlier) {
      if (scannedAt && !(earlier.offline && earlier.at === scannedAt.toISOString())) {
        throw new AppError(
          'IDEMPOTENCY_KEY_REUSED',
          409,
          'This idempotency key was already used for another scan.',
        );
      }
      return this.replay(tx, earlier, credential, member);
    }
    const clock = await this.checkins.clock(tx);
    const at = scannedAt ?? clock.now;
    const day = scannedAt ? await this.checkins.dayOf(tx, scannedAt) : clock.today;
    const scannedCode: ScannedCode =
      scanned.kind === 'qr' ? { kind: 'qr', code: scanned.code } : { kind: 'static' };
    const code = await checkCode(
      { blocked: credential.blocked, readSecret: () => this.qrSecretOf(credential) },
      scannedCode,
      at,
    );
    const nearest = await this.checkins.nearestAdmitted(tx, member.id, at);
    const evaluation = this.rules.evaluate({
      at,
      today: day,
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
        membership: await this.checkins.entryMembership(tx, member.id, clock.today, null),
      };
    }
    const checkin = await this.entries.record(tx, evaluation, {
      memberId: member.id,
      credentialId: credential.id,
      deviceId,
      staffId: null,
      method: credential.type,
      idempotencyKey,
      ...(scannedAt ? { at: scannedAt, offline: true } : {}),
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
  }

  private async replay(
    tx: Transaction,
    earlier: StoredCheckin,
    credential: ScannedCredentialRow,
    member: Member,
  ): Promise<EntryResult> {
    if (
      earlier.memberId !== member.id ||
      earlier.credentialId !== credential.id ||
      earlier.deviceId !== this.context.deviceId
    ) {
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
        null,
      ),
    };
  }

  private qrSecretOf(credential: ScannedCredentialRow): Uint8Array {
    try {
      if (!credential.qrSecret) {
        throw new UnreadableQrSecretError(credential.id);
      }
      return this.cipher.decrypt(credential.qrSecret, {
        orgId: this.context.orgId,
        credentialId: credential.id,
      });
    } catch (error) {
      if (error instanceof UnreadableQrSecretError) {
        throw new AppError('QR_UNREADABLE', 409, 'This QR cannot be read; reissue it at the desk.');
      }
      throw error;
    }
  }

  private deviceId(): string {
    const deviceId = this.context.deviceId;
    if (!deviceId) {
      throw new Error('A scan needs a paired device in the request context.');
    }
    return deviceId;
  }
}
