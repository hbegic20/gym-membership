import type { Database, Transaction } from '@gym/db';
import type { Member, UpdateMemberInput } from '@gym/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AuditLog } from '../../audit/audit-log';
import type { MembersRepository } from './members.repository';
import { MembersService } from './members.service';

const tx = {} as Transaction;
const MEMBER_ID = '019b1a2c-3d4e-7f00-8a00-000000000001';

const alex: Member = {
  id: MEMBER_ID,
  memberNumber: 7,
  name: 'Alex Adams',
  phone: '061 123 456',
  photoUrl: null,
  status: 'pending',
  paidUntil: null,
  hasLogin: false,
  createdAt: '2026-12-24T10:00:00.000Z',
};

function setup(stored: Member | null) {
  const repository = {
    list: vi.fn(async () => ({ items: [], nextAfterId: null })),
    find: vi.fn(async () => stored),
    findForUpdate: vi.fn(async () => stored),
    nextMemberNumber: vi.fn(async () => 7),
    insert: vi.fn(async () => alex),
    update: vi.fn(async (_tx: Transaction, _id: string, changes: UpdateMemberInput) => ({
      ...alex,
      ...stored,
      ...changes,
    })),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const db = { transaction: vi.fn(async (work: (tx: Transaction) => unknown) => work(tx)) };
  const service = new MembersService(
    db as unknown as Database,
    repository as unknown as MembersRepository,
    audit as unknown as AuditLog,
  );
  return { service, repository, audit };
}

describe('MembersService', () => {
  it('gives a new member the next number, status pending, and audits it in the same transaction', async () => {
    const { service, repository, audit } = setup(null);

    await service.create({ name: 'Alex Adams', phone: '061 123 456' });

    expect(repository.nextMemberNumber).toHaveBeenCalledWith(tx);
    expect(repository.insert).toHaveBeenCalledWith(tx, {
      name: 'Alex Adams',
      phone: '061 123 456',
      memberNumber: 7,
      status: 'pending',
    });
    expect(audit.record).toHaveBeenCalledWith(tx, {
      action: 'create',
      entity: 'member',
      entityId: MEMBER_ID,
      before: null,
      after: alex,
    });
  });

  it('answers MEMBER_NOT_FOUND for a member that is missing or in another gym', async () => {
    const { service, repository, audit } = setup(null);

    await expect(service.get(MEMBER_ID)).rejects.toMatchObject({ code: 'MEMBER_NOT_FOUND' });
    await expect(service.update(MEMBER_ID, { name: 'Sam Smith' })).rejects.toMatchObject({
      code: 'MEMBER_NOT_FOUND',
      status: 404,
    });
    expect(repository.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('audits a change with the member before and after', async () => {
    const { service, audit } = setup(alex);

    const updated = await service.update(MEMBER_ID, { phone: null });

    expect(updated.phone).toBeNull();
    expect(audit.record).toHaveBeenCalledWith(tx, {
      action: 'update',
      entity: 'member',
      entityId: MEMBER_ID,
      before: alex,
      after: { ...alex, phone: null },
    });
  });

  it.each<[string, UpdateMemberInput]>([
    ['the same name', { name: 'Alex Adams' }],
    ['the same phone', { phone: '061 123 456' }],
    ['both unchanged', { name: 'Alex Adams', phone: '061 123 456' }],
  ])('writes and audits nothing when the update sends %s', async (_case, changes) => {
    const { service, repository, audit } = setup(alex);

    expect(await service.update(MEMBER_ID, changes)).toEqual(alex);
    expect(repository.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('writes only the fields that really changed', async () => {
    const { service, repository } = setup(alex);

    await service.update(MEMBER_ID, { name: 'Alex Brown', phone: '061 123 456' });

    expect(repository.update).toHaveBeenCalledWith(tx, MEMBER_ID, { name: 'Alex Brown' });
  });

  it('turns the last row of a page into the next cursor', async () => {
    const { service, repository } = setup(null);
    repository.list.mockResolvedValue({ items: [alex], nextAfterId: MEMBER_ID } as never);

    const page = await service.list({ limit: 1 });
    const following = await service.list({ limit: 1, cursor: page.nextCursor ?? undefined });

    expect(page.items).toEqual([alex]);
    expect(page.nextCursor).toEqual(expect.any(String));
    expect(repository.list).toHaveBeenLastCalledWith({ limit: 1, afterId: MEMBER_ID });
    expect(following.nextCursor).toBe(page.nextCursor);
  });

  it('ends the list with a null cursor on the last page', async () => {
    const { service } = setup(null);

    expect(await service.list({ limit: 50 })).toEqual({ items: [], nextCursor: null });
  });

  it('keeps names out of the cursor', async () => {
    const { service, repository } = setup(null);
    repository.list.mockResolvedValue({ items: [alex], nextAfterId: MEMBER_ID } as never);

    const { nextCursor } = await service.list({ limit: 1 });

    expect(Buffer.from(nextCursor ?? '', 'base64url').toString()).not.toContain('Alex');
  });

  it('refuses a cursor it did not write before querying', async () => {
    const { service, repository } = setup(null);

    await expect(service.list({ limit: 50, cursor: 'forged' })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect(repository.list).not.toHaveBeenCalled();
  });
});
