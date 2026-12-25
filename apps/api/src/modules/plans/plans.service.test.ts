import type { Database, Transaction } from '@gym/db';
import type { Plan, UpdatePlanInput } from '@gym/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditLog } from '../../audit/audit-log';
import type { PlansRepository } from './plans.repository';
import { PlansService } from './plans.service';

const tx = {} as Transaction;
const PLAN_ID = '019b1a2c-3d4e-7f00-8a00-000000000001';
const ARCHIVED_AT = '2026-12-01T10:00:00.000Z';

const monthly: Plan = {
  id: PLAN_ID,
  name: 'Monthly',
  priceFeninga: 5000,
  type: 'days',
  length: 30,
  validDays: null,
  archivedAt: null,
};

function setup(stored: Plan | null) {
  const repository = {
    list: vi.fn(),
    find: vi.fn(),
    findForUpdate: vi.fn(async () => stored),
    insert: vi.fn(async () => monthly),
    update: vi.fn(async (_tx: Transaction, _id: string, changes: UpdatePlanInput) => ({
      ...monthly,
      ...stored,
      ...changes,
    })),
    setArchived: vi.fn(async (_tx: Transaction, _id: string, archived: boolean) => ({
      ...monthly,
      ...stored,
      archivedAt: archived ? ARCHIVED_AT : null,
    })),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const db = { transaction: vi.fn(async (work: (tx: Transaction) => unknown) => work(tx)) };
  const service = new PlansService(
    db as unknown as Database,
    repository as unknown as PlansRepository,
    audit as unknown as AuditLog,
  );
  return { service, repository, audit };
}

describe('PlansService', () => {
  let archived: Plan;

  beforeEach(() => {
    archived = { ...monthly, archivedAt: ARCHIVED_AT };
  });

  it('audits a new plan in the same transaction', async () => {
    const { service, audit } = setup(null);

    await service.create({ name: 'Monthly', priceFeninga: 5000, type: 'days', length: 30 });

    expect(audit.record).toHaveBeenCalledWith(tx, {
      action: 'create',
      entity: 'plan',
      entityId: PLAN_ID,
      before: null,
      after: monthly,
    });
  });

  it('answers PLAN_NOT_FOUND for a plan that is missing or in another gym', async () => {
    const { service, repository } = setup(null);
    repository.find.mockResolvedValue(null);

    await expect(service.get(PLAN_ID)).rejects.toMatchObject({ code: 'PLAN_NOT_FOUND' });
    for (const change of [
      () => service.update(PLAN_ID, { name: 'Yearly' }),
      () => service.archive(PLAN_ID),
      () => service.restore(PLAN_ID),
    ]) {
      await expect(change()).rejects.toMatchObject({ code: 'PLAN_NOT_FOUND', status: 404 });
    }
  });

  it('refuses to change an archived plan', async () => {
    const { service, repository, audit } = setup(archived);

    await expect(service.update(PLAN_ID, { priceFeninga: 5500 })).rejects.toMatchObject({
      code: 'PLAN_ARCHIVED',
      status: 409,
    });
    expect(repository.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('writes only the fields that changed and audits before and after', async () => {
    const { service, repository, audit } = setup(monthly);

    const updated = await service.update(PLAN_ID, { name: 'Monthly', priceFeninga: 5500 });

    expect(repository.update).toHaveBeenCalledWith(tx, PLAN_ID, { priceFeninga: 5500 });
    expect(updated.priceFeninga).toBe(5500);
    expect(audit.record).toHaveBeenCalledWith(tx, {
      action: 'update',
      entity: 'plan',
      entityId: PLAN_ID,
      before: monthly,
      after: updated,
    });
  });

  it('writes and audits nothing when an update changes nothing', async () => {
    const { service, repository, audit } = setup(monthly);

    const result = await service.update(PLAN_ID, { name: 'Monthly', priceFeninga: 5000 });

    expect(result).toEqual(monthly);
    expect(repository.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it.each([
    ['archive', 'active', true, 'archive'],
    ['restore', 'archived', true, 'restore'],
    ['archive', 'archived', false, null],
    ['restore', 'active', false, null],
  ] as const)('%s on an %s plan writes: %s', async (operation, state, writes, auditedAction) => {
    const { service, repository, audit } = setup(state === 'archived' ? archived : monthly);

    const result = await service[operation](PLAN_ID);

    expect(result.archivedAt === null).toBe(operation === 'restore');
    expect(repository.setArchived).toHaveBeenCalledTimes(writes ? 1 : 0);
    expect(audit.record).toHaveBeenCalledTimes(auditedAction ? 1 : 0);
    if (auditedAction) {
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ action: auditedAction, entityId: PLAN_ID }),
      );
    }
  });
});
