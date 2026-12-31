import { createHash } from 'node:crypto';
import type { Database, Transaction } from '@gym/db';
import {
  OFFLINE_FUTURE_TOLERANCE_MINUTES,
  OFFLINE_MAX_AGE_HOURS,
  parseScanCode,
  type EntryResult,
  type OfflineOutcome,
  type OfflineShown,
  type SyncCheckinItem,
  type SyncCheckinOutcome,
  type SyncCheckinsInput,
  type SyncCheckinsResult,
} from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { AuditLog } from '../../audit/audit-log';
import { RequestContext } from '../../context/request-context';
import { DATABASE } from '../../database/database.module';
import { AppError } from '../../errors/app-error';
import { violatesConstraint } from '../../errors/database-errors';
import { CheckinsRepository, type OfflineScanRecord } from './checkins.repository';
import { ScanService, UNKNOWN_CODE } from './scan.service';
import { UnknownCodeLimit } from './unknown-code-limit';

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const ATTEMPTS = 2;
const RACED_KEYS = [
  'offline_scans_org_id_idempotency_key_unique',
  'checkins_org_id_idempotency_key_unique',
];

interface Stored {
  scan: OfflineScanRecord;
  fresh: boolean;
}

function admits(result: OfflineShown | OfflineOutcome): boolean {
  return result === 'ok' || result === 'warn';
}

function outcomeOf(result: EntryResult): OfflineOutcome {
  return result.member === null ? 'unknown' : result.decision.result;
}

function synced({ outcome, reason, mismatch }: OfflineScanRecord): SyncCheckinOutcome {
  return { kind: 'synced', outcome, reason, mismatch };
}

function keyReused(): AppError {
  return new AppError(
    'IDEMPOTENCY_KEY_REUSED',
    409,
    'This idempotency key was already used for another scan.',
  );
}

@Injectable()
export class OfflineSyncService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CheckinsRepository) private readonly checkins: CheckinsRepository,
    @Inject(ScanService) private readonly scans: ScanService,
    @Inject(AuditLog) private readonly audit: AuditLog,
    @Inject(RequestContext) private readonly context: RequestContext,
    @Inject(UnknownCodeLimit) private readonly unknownCodes: UnknownCodeLimit,
  ) {}

  async sync({ items }: SyncCheckinsInput): Promise<SyncCheckinsResult> {
    const results: SyncCheckinsResult['items'] = [];
    for (const item of items) {
      results.push({ idempotencyKey: item.idempotencyKey, outcome: await this.syncOne(item) });
    }
    return { items: results };
  }

  private async syncOne(item: SyncCheckinItem): Promise<SyncCheckinOutcome> {
    const deviceId = this.deviceId();
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
      try {
        const { scan, fresh } = await this.db.transaction((tx) => this.store(tx, item));
        if (fresh && scan.outcome === 'unknown') {
          this.unknownCodes.recordUnknown(deviceId);
        }
        return synced(scan);
      } catch (error) {
        if (error instanceof AppError) {
          return { kind: 'error', code: error.code };
        }
        if (!RACED_KEYS.some((constraint) => violatesConstraint(error, constraint))) {
          throw error;
        }
      }
    }
    return { kind: 'error', code: keyReused().code };
  }

  private async store(tx: Transaction, item: SyncCheckinItem): Promise<Stored> {
    const codeHash = this.codeHash(item.code);
    const earlier = await this.checkins.findOfflineScan(tx, item.idempotencyKey);
    if (earlier) {
      return { scan: this.replay(earlier, item, codeHash), fresh: false };
    }
    if (!this.unknownCodes.mayScan(this.deviceId())) {
      throw new AppError('RATE_LIMITED', 429, 'Too many unknown codes from this device.');
    }
    const scannedAt = new Date(item.scannedAt);
    const { now } = await this.checkins.clock(tx);
    const pairedAt = await this.checkins.devicePairedAt(tx);
    if (
      now.getTime() - scannedAt.getTime() > OFFLINE_MAX_AGE_HOURS * HOUR_MS ||
      scannedAt < pairedAt
    ) {
      throw new AppError('SYNC_ITEM_TOO_OLD', 422, 'This offline scan is too old to sync.');
    }
    if (scannedAt.getTime() - now.getTime() > OFFLINE_FUTURE_TOLERANCE_MINUTES * MINUTE_MS) {
      throw new AppError('SYNC_ITEM_IN_FUTURE', 422, 'This offline scan is dated in the future.');
    }
    const scanned = parseScanCode(item.code);
    const result =
      scanned.kind === 'invalid'
        ? UNKNOWN_CODE
        : await this.scans.scanIn(tx, scanned, item.idempotencyKey, scannedAt);
    const outcome = outcomeOf(result);
    const scan = await this.checkins.insertOfflineScan(tx, {
      idempotencyKey: item.idempotencyKey,
      scannedAt,
      scannedCodeHash: codeHash,
      memberId: result.member?.id ?? null,
      checkinId: result.checkin?.id ?? null,
      shown: item.shown,
      outcome,
      reason: outcome === 'unknown' ? null : result.decision.reason,
      mismatch: admits(item.shown) !== admits(outcome),
    });
    const { scannedCodeHash: _scannedCodeHash, ...audited } = scan;
    await this.audit.record(tx, {
      action: 'create',
      entity: 'offline_scan',
      entityId: scan.id,
      before: null,
      after: audited,
    });
    return { scan, fresh: true };
  }

  private replay(
    earlier: OfflineScanRecord,
    item: SyncCheckinItem,
    codeHash: string,
  ): OfflineScanRecord {
    if (
      earlier.deviceId !== this.deviceId() ||
      earlier.scannedCodeHash !== codeHash ||
      earlier.scannedAt !== new Date(item.scannedAt).toISOString()
    ) {
      throw keyReused();
    }
    return earlier;
  }

  private codeHash(code: string): string {
    return createHash('sha256').update(`${this.context.orgId}:${code}`).digest('hex');
  }

  private deviceId(): string {
    const deviceId = this.context.deviceId;
    if (!deviceId) {
      throw new Error('Syncing offline scans needs a paired device in the request context.');
    }
    return deviceId;
  }
}
