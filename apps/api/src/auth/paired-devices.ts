import { devices, type Database } from '@gym/db';
import type { DeviceKind } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { DATABASE } from '../database/database.module';

export interface PairedDevice {
  id: string;
  orgId: string;
  kind: DeviceKind;
}

@Injectable()
export class PairedDevices {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async findActiveByTokenHashAcrossGyms(tokenHash: string): Promise<PairedDevice | null> {
    const [row] = await this.db
      .select({
        id: devices.id,
        orgId: devices.orgId,
        kind: devices.kind,
        seenRecently: sql<boolean>`${devices.lastSeenAt} >= now() - interval '1 minute'`,
      })
      .from(devices)
      .where(and(eq(devices.tokenHash, tokenHash), isNull(devices.revokedAt)))
      .limit(1);
    if (!row) {
      return null;
    }
    if (!row.seenRecently) {
      await this.db
        .update(devices)
        .set({ lastSeenAt: sql`now()` })
        .where(and(eq(devices.orgId, row.orgId), eq(devices.id, row.id)));
    }
    return { id: row.id, orgId: row.orgId, kind: row.kind };
  }
}
