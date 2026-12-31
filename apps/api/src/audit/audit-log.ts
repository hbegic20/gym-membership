import { auditLog, type Transaction } from '@gym/db';
import type {
  Checkin,
  Credential,
  Device,
  Me,
  Member,
  Membership,
  OfflineScan,
  Payment,
  Plan,
} from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { RequestContext } from '../context/request-context';

interface AuditSnapshots {
  checkin: Checkin & { overrideReason?: string };
  credential: Credential;
  device: Device;
  member: Member;
  membership: Membership;
  offline_scan: OfflineScan;
  payment: Payment;
  plan: Plan;
  user: Pick<Me['user'], 'id' | 'role' | 'locale'>;
}

export type AuditEntity = keyof AuditSnapshots;

export type AuditAction =
  'create' | 'update' | 'archive' | 'restore' | 'storno' | 'cancel' | 'revoke' | 'block';

export interface AuditEntry<Entity extends AuditEntity> {
  action: AuditAction;
  entity: Entity;
  entityId: string;
  before: AuditSnapshots[Entity] | null;
  after: AuditSnapshots[Entity] | null;
}

@Injectable()
export class AuditLog {
  constructor(@Inject(RequestContext) private readonly context: RequestContext) {}

  async record<Entity extends AuditEntity>(
    tx: Transaction,
    entry: AuditEntry<Entity>,
  ): Promise<void> {
    const actorId = this.context.userId ?? null;
    const actorDeviceId = this.context.deviceId ?? null;
    if (!actorId && !actorDeviceId) {
      throw new Error(
        'An audited change needs a signed-in user or a paired device in the request context.',
      );
    }
    await tx.insert(auditLog).values({
      orgId: this.context.orgId,
      actorId,
      actorDeviceId,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      before: entry.before,
      after: entry.after,
    });
  }
}
