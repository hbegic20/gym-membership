import { auditLog, type Transaction } from '@gym/db';
import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../context/request-context';
import { AuditLog } from './audit-log';

const GYM = '019b1a2c-3d4e-7f00-8a00-00000000000a';
const USER = '019b1a2c-3d4e-7f00-8a00-000000000001';
const DEVICE = '019b1a2c-3d4e-7f00-8a00-000000000002';
const ENTITY = '019b1a2c-3d4e-7f00-8a00-000000000003';

function setup(actor: { userId?: string; deviceId?: string }) {
  const values = vi.fn(async () => undefined);
  const insert = vi.fn(() => ({ values }));
  const tx = { insert } as unknown as Transaction;
  const context = { orgId: GYM, ...actor } as unknown as RequestContext;
  return { audit: new AuditLog(context), tx, insert, values };
}

const entry = {
  action: 'revoke',
  entity: 'device',
  entityId: ENTITY,
  before: null,
  after: null,
} as const;

describe('AuditLog', () => {
  it.each([
    ['a user', { userId: USER }, { actorId: USER, actorDeviceId: null }],
    ['a device', { deviceId: DEVICE }, { actorId: null, actorDeviceId: DEVICE }],
    [
      'a user at a device',
      { userId: USER, deviceId: DEVICE },
      { actorId: USER, actorDeviceId: DEVICE },
    ],
  ])('records %s as the actor', async (_name, actor, expected) => {
    const { audit, tx, insert, values } = setup(actor);

    await audit.record(tx, entry);

    expect(insert).toHaveBeenCalledWith(auditLog);
    expect(values).toHaveBeenCalledWith({
      orgId: GYM,
      ...expected,
      action: 'revoke',
      entity: 'device',
      entityId: ENTITY,
      before: null,
      after: null,
    });
  });

  it('refuses a change with no user and no device', async () => {
    const { audit, tx, insert } = setup({});

    await expect(audit.record(tx, entry)).rejects.toThrow('signed-in user or a paired device');
    expect(insert).not.toHaveBeenCalled();
  });
});
