import { devices, organizations, type Database, type Transaction } from '@gym/db';
import type { CreateDeviceInput, CurrentDevice, Device } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { RequestContext } from '../../context/request-context';
import { DATABASE } from '../../database/database.module';

const deviceColumns = {
  id: devices.id,
  name: devices.name,
  kind: devices.kind,
  lastSeenAt: devices.lastSeenAt,
  revokedAt: devices.revokedAt,
  createdAt: devices.createdAt,
};

type DeviceRow = { [Key in keyof typeof deviceColumns]: (typeof devices.$inferSelect)[Key] };

function toDevice(row: DeviceRow): Device {
  return {
    ...row,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class DevicesRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async list(): Promise<Device[]> {
    const rows = await this.db
      .select(deviceColumns)
      .from(devices)
      .where(eq(devices.orgId, this.context.orgId))
      .orderBy(asc(sql`${devices.revokedAt} is not null`), asc(devices.createdAt), asc(devices.id));
    return rows.map(toDevice);
  }

  async findForUpdate(tx: Transaction, id: string): Promise<Device | null> {
    const [row] = await tx
      .select(deviceColumns)
      .from(devices)
      .where(this.byId(id))
      .limit(1)
      .for('update');
    return row ? toDevice(row) : null;
  }

  async insert(tx: Transaction, input: CreateDeviceInput, tokenHash: string): Promise<Device> {
    const [row] = await tx
      .insert(devices)
      .values({ ...input, tokenHash, orgId: this.context.orgId, createdBy: this.ownerId() })
      .returning(deviceColumns);
    if (!row) {
      throw new Error('Inserting a device returned no row.');
    }
    return toDevice(row);
  }

  async revoke(tx: Transaction, id: string): Promise<Device> {
    const [row] = await tx
      .update(devices)
      .set({ revokedAt: sql`now()`, revokedBy: this.ownerId() })
      .where(this.byId(id))
      .returning(deviceColumns);
    if (!row) {
      throw new Error('Revoking a locked device changed no row.');
    }
    return toDevice(row);
  }

  async current(): Promise<CurrentDevice | null> {
    const deviceId = this.context.deviceId;
    if (!deviceId) {
      throw new Error('Reading the current device needs a paired device in the request context.');
    }
    const [row] = await this.db
      .select({
        device: deviceColumns,
        gym: { id: organizations.id, name: organizations.name, slug: organizations.slug },
      })
      .from(devices)
      .innerJoin(organizations, eq(organizations.id, devices.orgId))
      .where(and(this.byId(deviceId), isNull(devices.revokedAt)))
      .limit(1);
    return row ? { device: toDevice(row.device), gym: row.gym } : null;
  }

  private ownerId(): string {
    const ownerId = this.context.userId;
    if (!ownerId) {
      throw new Error('Changing a device needs a signed-in owner in the request context.');
    }
    return ownerId;
  }

  private byId(id: string): SQL | undefined {
    return and(eq(devices.orgId, this.context.orgId), eq(devices.id, id));
  }
}
