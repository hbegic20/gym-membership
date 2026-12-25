import type { Database, Transaction } from '@gym/db';
import type { Me } from '@gym/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AuditLog } from '../../audit/audit-log';
import type { MeRepository } from './me.repository';
import { MeService } from './me.service';

const tx = {} as Transaction;

const me: Me = {
  user: {
    id: '019b1a2c-3d4e-7f00-8a00-000000000001',
    name: 'Demo Reception',
    email: 'reception@demo-gym.test',
    role: 'reception',
    locale: 'bs',
  },
  gym: { id: '019b1a2c-3d4e-7f00-8a00-000000000002', name: 'Demo Gym', slug: 'demo-gym' },
};

function setup(stored: Me['user'] | null = me.user) {
  const repository = {
    find: vi.fn(async () => (stored ? me : null)),
    findUserForUpdate: vi.fn(async () => stored),
    setLocale: vi.fn(async (_tx: Transaction, locale: Me['user']['locale']) => ({
      ...me.user,
      locale,
    })),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const db = { transaction: vi.fn(async (work: (tx: Transaction) => unknown) => work(tx)) };
  const service = new MeService(
    db as unknown as Database,
    repository as unknown as MeRepository,
    audit as unknown as AuditLog,
  );
  return { service, repository, audit };
}

describe('MeService', () => {
  it('saves a new language and audits it in the same transaction', async () => {
    const { service, repository, audit } = setup();

    await service.update({ locale: 'en' });

    expect(repository.setLocale).toHaveBeenCalledWith(tx, 'en');
    expect(audit.record).toHaveBeenCalledWith(tx, {
      action: 'update',
      entity: 'user',
      entityId: me.user.id,
      before: { id: me.user.id, role: 'reception', locale: 'bs' },
      after: { id: me.user.id, role: 'reception', locale: 'en' },
    });
  });

  it('writes nothing when the language does not change', async () => {
    const { service, repository, audit } = setup();

    await service.update({ locale: 'bs' });

    expect(repository.setLocale).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('answers UNAUTHENTICATED when the session user is gone', async () => {
    const { service } = setup(null);

    await expect(service.update({ locale: 'en' })).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
      status: 401,
    });
  });
});
