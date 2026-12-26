import type { Database, Transaction } from '@gym/db';
import type { CurrentDevice, Device } from '@gym/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AuditLog } from '../../audit/audit-log';
import { hashDeviceToken, isDeviceToken } from '../../auth/device-token';
import type { DevicesRepository } from './devices.repository';
import { DevicesService } from './devices.service';

const tx = {} as Transaction;
const DEVICE_ID = '019b1a2c-3d4e-7f00-8a00-000000000001';
const REVOKED_AT = '2026-12-26T10:00:00.000Z';

const frontDesk: Device = {
  id: DEVICE_ID,
  name: 'Front desk',
  kind: 'reception_pc',
  lastSeenAt: null,
  revokedAt: null,
  createdAt: '2026-12-20T10:00:00.000Z',
};

const current: CurrentDevice = {
  device: frontDesk,
  gym: { id: '019b1a2c-3d4e-7f00-8a00-00000000000a', name: 'Test Gym', slug: 'test-gym' },
};

function setup(stored: Device | null) {
  const repository = {
    list: vi.fn(async () => [frontDesk]),
    findForUpdate: vi.fn(async () => stored),
    insert: vi.fn(async () => frontDesk),
    revoke: vi.fn(async () => ({ ...frontDesk, revokedAt: REVOKED_AT })),
    current: vi.fn(async (): Promise<CurrentDevice | null> => current),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const db = { transaction: vi.fn(async (work: (tx: Transaction) => unknown) => work(tx)) };
  const service = new DevicesService(
    db as unknown as Database,
    repository as unknown as DevicesRepository,
    audit as unknown as AuditLog,
  );
  return { service, repository, audit };
}

describe('DevicesService', () => {
  it('stores only the hash of a new token and audits the device in the same transaction', async () => {
    const { service, repository, audit } = setup(null);

    const { device, token } = await service.create({ name: 'Front desk', kind: 'reception_pc' });

    expect(device).toEqual(frontDesk);
    expect(isDeviceToken(token)).toBe(true);
    expect(repository.insert).toHaveBeenCalledWith(
      tx,
      { name: 'Front desk', kind: 'reception_pc' },
      hashDeviceToken(token),
    );
    expect(audit.record).toHaveBeenCalledWith(tx, {
      action: 'create',
      entity: 'device',
      entityId: DEVICE_ID,
      before: null,
      after: frontDesk,
    });
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(token);
  });

  it('gives every new device its own token', async () => {
    const { service } = setup(null);
    const input = { name: 'Front desk', kind: 'tablet' } as const;

    const [first, second] = await Promise.all([service.create(input), service.create(input)]);

    expect(first.token).not.toBe(second.token);
  });

  it('revokes an active device and audits it', async () => {
    const { service, repository, audit } = setup(frontDesk);

    const revoked = await service.revoke(DEVICE_ID);

    expect(revoked.revokedAt).toBe(REVOKED_AT);
    expect(repository.revoke).toHaveBeenCalledWith(tx, DEVICE_ID);
    expect(audit.record).toHaveBeenCalledWith(tx, {
      action: 'revoke',
      entity: 'device',
      entityId: DEVICE_ID,
      before: frontDesk,
      after: revoked,
    });
  });

  it('returns a device that is already revoked without writing or auditing again', async () => {
    const alreadyRevoked = { ...frontDesk, revokedAt: REVOKED_AT };
    const { service, repository, audit } = setup(alreadyRevoked);

    await expect(service.revoke(DEVICE_ID)).resolves.toEqual(alreadyRevoked);
    expect(repository.revoke).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('answers DEVICE_NOT_FOUND for a device that is missing or in another gym', async () => {
    const { service, audit } = setup(null);

    await expect(service.revoke(DEVICE_ID)).rejects.toMatchObject({
      code: 'DEVICE_NOT_FOUND',
      status: 404,
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('answers DEVICE_NOT_PAIRED when the calling device was revoked during the request', async () => {
    const { service, repository } = setup(null);
    repository.current.mockResolvedValue(null);

    await expect(service.current()).rejects.toMatchObject({
      code: 'DEVICE_NOT_PAIRED',
      status: 401,
    });
  });

  it('describes the calling device and its gym', async () => {
    const { service } = setup(null);

    await expect(service.current()).resolves.toEqual(current);
  });
});
