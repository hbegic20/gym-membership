import type { Database } from '@gym/db';
import type { CreateDeviceInput, CurrentDevice, Device, DeviceList } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { AuditLog } from '../../audit/audit-log';
import { hashDeviceToken, newDeviceToken } from '../../auth/device-token';
import { DATABASE } from '../../database/database.module';
import { AppError } from '../../errors/app-error';
import { DevicesRepository } from './devices.repository';

export interface PairedDevice {
  device: Device;
  token: string;
}

@Injectable()
export class DevicesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(DevicesRepository) private readonly devices: DevicesRepository,
    @Inject(AuditLog) private readonly audit: AuditLog,
  ) {}

  async list(): Promise<DeviceList> {
    return { items: await this.devices.list() };
  }

  async create(input: CreateDeviceInput): Promise<PairedDevice> {
    const token = newDeviceToken();
    const device = await this.db.transaction(async (tx) => {
      const created = await this.devices.insert(tx, input, hashDeviceToken(token));
      await this.audit.record(tx, {
        action: 'create',
        entity: 'device',
        entityId: created.id,
        before: null,
        after: created,
      });
      return created;
    });
    return { device, token };
  }

  async revoke(id: string): Promise<Device> {
    return this.db.transaction(async (tx) => {
      const device = await this.devices.findForUpdate(tx, id);
      if (!device) {
        throw new AppError('DEVICE_NOT_FOUND', 404, 'This device does not exist.');
      }
      if (device.revokedAt) {
        return device;
      }
      const revoked = await this.devices.revoke(tx, id);
      await this.audit.record(tx, {
        action: 'revoke',
        entity: 'device',
        entityId: id,
        before: device,
        after: revoked,
      });
      return revoked;
    });
  }

  async current(): Promise<CurrentDevice> {
    const current = await this.devices.current();
    if (!current) {
      throw new AppError('DEVICE_NOT_PAIRED', 401, 'This device is not paired or was revoked.');
    }
    return current;
  }
}
