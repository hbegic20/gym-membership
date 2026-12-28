import { createSecretKey } from 'node:crypto';
import type { Database, Transaction } from '@gym/db';
import type { Checkin, Member, Membership } from '@gym/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AuditEntity, AuditEntry, AuditLog } from '../../audit/audit-log';
import type { RequestContext } from '../../context/request-context';
import { QrSecretCipher } from '../../crypto/qr-secret-cipher';
import type { MembersRepository } from '../members/members.repository';
import type { CheckinsRepository, NewCheckin, ScannedCredentialRow } from './checkins.repository';
import { CheckinService, type EntryMembershipFacts } from './checkins.service';
import { EntryRecorder } from './entry-recorder';
import { ScanService } from './scan.service';
import { UnknownCodeLimit } from './unknown-code-limit';

const tx = {} as Transaction;
const GYM_ID = '019b1a2c-3d4e-7f00-8a00-00000000000a';
const MEMBER_ID = '019b1a2c-3d4e-7f00-8a00-000000000001';
const OTHER_MEMBER_ID = '019b1a2c-3d4e-7f00-8a00-000000000009';
const CARD_ID = '019b1a2c-3d4e-7f00-8a00-000000000002';
const PACK_ID = '019b1a2c-3d4e-7f00-8a00-000000000003';
const NEXT_PACK_ID = '019b1a2c-3d4e-7f00-8a00-000000000004';
const DEVICE_ID = '019b1a2c-3d4e-7f00-8a00-000000000005';
const CHECKIN_ID = '019b1a2c-3d4e-7f00-8a00-000000000006';
const NOW = new Date('2026-12-27T10:00:00.000Z');
const TODAY = '2026-12-27';
const KEY = 'scan-key-0001';

const member: Member = {
  id: MEMBER_ID,
  memberNumber: 42,
  name: 'Alex Morgan',
  phone: null,
  photoUrl: null,
  status: 'active',
  paidUntil: '2027-01-20',
  hasLogin: true,
  createdAt: '2026-12-01T10:00:00.000Z',
};

const card: ScannedCredentialRow = {
  id: CARD_ID,
  memberId: MEMBER_ID,
  type: 'card',
  blocked: false,
  qrSecret: null,
};

function pack(overrides: Partial<EntryMembershipFacts> = {}): EntryMembershipFacts {
  return {
    id: PACK_ID,
    startsOn: '2026-12-20',
    endsOn: '2027-01-20',
    visitsLeft: 10,
    frozenUntil: null,
    cancelledAt: null,
    createdAt: new Date('2026-12-20T09:00:00.000Z'),
    ...overrides,
  };
}

function storedMembership(facts: EntryMembershipFacts): Membership {
  return {
    id: facts.id,
    memberId: MEMBER_ID,
    planId: '019b1a2c-3d4e-7f00-8a00-0000000000aa',
    startsOn: facts.startsOn,
    endsOn: facts.endsOn,
    visitsLeft: facts.visitsLeft,
    frozenUntil: facts.frozenUntil,
    cancelledAt: null,
  };
}

function checkinOf(values: Omit<NewCheckin, 'deviceId' | 'staffId'>): Checkin {
  return {
    id: CHECKIN_ID,
    memberId: values.memberId,
    deviceId: DEVICE_ID,
    staffId: null,
    method: values.method,
    result: values.result,
    reason: values.reason,
    visitsLeftAfter: values.visitsLeftAfter,
    overrideOf: null,
    offline: false,
    at: NOW.toISOString(),
  };
}

function setup({
  credential = card as ScannedCredentialRow | null,
  memberships = [pack()],
  earlier = null as (Checkin & { credentialId: string | null }) | null,
  nearest = null as Checkin | null,
  current = undefined as ScannedCredentialRow | null | undefined,
} = {}) {
  const writes: string[] = [];
  const stored = new Map(memberships.map((facts) => [facts.id, storedMembership(facts)]));
  const repository = {
    findCredential: vi.fn(async () => credential),
    credentialById: vi.fn(async () => (current === undefined ? credential : current)),
    findByIdempotencyKey: vi.fn(async () => earlier),
    clock: vi.fn(async () => ({ now: NOW, today: TODAY, graceDays: 3 })),
    nearestAdmitted: vi.fn(async () => nearest),
    memberships: vi.fn(async () =>
      memberships.map((facts) => {
        const { startsOn, endsOn, visitsLeft } = stored.get(facts.id) ?? facts;
        return { ...facts, startsOn, endsOn, visitsLeft };
      }),
    ),
    findMembership: vi.fn(async (_tx: Transaction, id: string) => stored.get(id) ?? null),
    movePack: vi.fn(
      async (
        _tx: Transaction,
        move: { membershipId: string; startsOn: string; endsOn: string },
      ) => {
        writes.push(`move ${move.membershipId}`);
        const moved = { ...(stored.get(move.membershipId) as Membership), ...move };
        stored.set(move.membershipId, moved);
        return moved;
      },
    ),
    useVisit: vi.fn(async (_tx: Transaction, id: string) => {
      writes.push(`visit ${id}`);
      const before = stored.get(id) as Membership;
      const used = { ...before, visitsLeft: (before.visitsLeft ?? 0) - 1 };
      stored.set(id, used);
      return used;
    }),
    recordHistory: vi.fn(async (_tx: Transaction, membership: Membership, change: string) => {
      writes.push(`history ${change} ${membership.id}`);
    }),
    insertCheckin: vi.fn(async (_tx: Transaction, values: NewCheckin) => {
      writes.push('checkin');
      return checkinOf(values);
    }),
    entryMembership: vi.fn(async () => null),
  };
  const members = {
    findForUpdate: vi.fn(async (_tx: Transaction, id: string) =>
      id === MEMBER_ID ? member : null,
    ),
    setStatus: vi.fn(async (_tx: Transaction, _id: string, status: Member['status']) => ({
      ...member,
      status,
    })),
  };
  const audit = {
    record: vi.fn(async (_tx: Transaction, entry: AuditEntry<AuditEntity>) => {
      writes.push(`audit ${entry.action} ${entry.entity}`);
    }),
  };
  const db = { transaction: vi.fn(async (work: (tx: Transaction) => unknown) => work(tx)) };
  const cipher = new QrSecretCipher(createSecretKey(Buffer.alloc(32, 7)));
  const context = { orgId: GYM_ID, deviceId: DEVICE_ID } as RequestContext;
  const limit = new UnknownCodeLimit();
  const service = new ScanService(
    db as unknown as Database,
    repository as unknown as CheckinsRepository,
    members as unknown as MembersRepository,
    new CheckinService(),
    cipher,
    new EntryRecorder(
      repository as unknown as CheckinsRepository,
      members as unknown as MembersRepository,
      audit as unknown as AuditLog,
    ),
    context,
    limit,
  );
  return { service, repository, members, audit, writes, limit };
}

describe('ScanService', () => {
  it('admits an active member, uses one visit and audits everything in one transaction', async () => {
    const { service, repository, writes } = setup();

    const result = await service.scan({ code: 'CARD-001', idempotencyKey: KEY });

    expect(result.decision).toMatchObject({ result: 'ok', reason: 'active' });
    expect(result.checkin).toMatchObject({ method: 'card', visitsLeftAfter: 9 });
    expect(result.member).toEqual({
      id: MEMBER_ID,
      memberNumber: 42,
      name: 'Alex Morgan',
      photoUrl: null,
      status: 'active',
    });
    expect(repository.insertCheckin).toHaveBeenCalledWith(tx, {
      memberId: MEMBER_ID,
      membershipId: PACK_ID,
      credentialId: CARD_ID,
      deviceId: DEVICE_ID,
      staffId: null,
      method: 'card',
      result: 'ok',
      reason: 'active',
      visitsLeftAfter: 9,
      idempotencyKey: KEY,
    });
    expect(writes).toEqual([
      `visit ${PACK_ID}`,
      `history visit_used ${PACK_ID}`,
      'audit update membership',
      'checkin',
      'audit create checkin',
    ]);
  });

  it.each(['', 'Q123', 'not a code!'])(
    'answers an unreadable code %j without touching the database',
    async (code) => {
      const { service, repository, members } = setup();

      const result = await service.scan({ code, idempotencyKey: KEY });

      expect(result).toEqual({
        decision: { result: 'denied', reason: null },
        checkin: null,
        repeatOf: null,
        member: null,
        membership: null,
      });
      expect(repository.findCredential).not.toHaveBeenCalled();
      expect(members.findForUpdate).not.toHaveBeenCalled();
    },
  );

  it('answers an unknown code without storing anything', async () => {
    const { service, members, writes } = setup({ credential: null });

    const result = await service.scan({ code: 'CARD-404', idempotencyKey: KEY });

    expect(result.decision).toEqual({ result: 'denied', reason: null });
    expect(result.member).toBeNull();
    expect(members.findForUpdate).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('stores a blocked card as denied without using a visit', async () => {
    const { service, repository, writes } = setup({ credential: { ...card, blocked: true } });

    const result = await service.scan({ code: 'CARD-001', idempotencyKey: KEY });

    expect(result.decision).toEqual({ result: 'denied', reason: 'code_blocked' });
    expect(repository.useVisit).not.toHaveBeenCalled();
    expect(repository.insertCheckin).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ result: 'denied', membershipId: null, visitsLeftAfter: null }),
    );
    expect(writes).toEqual(['checkin', 'audit create checkin']);
  });

  it('answers a repeat within 120 s with the earlier entry and writes nothing', async () => {
    const earlierEntry = checkinOf({
      memberId: MEMBER_ID,
      membershipId: PACK_ID,
      credentialId: CARD_ID,
      method: 'card',
      result: 'ok',
      reason: 'active',
      visitsLeftAfter: 9,
      idempotencyKey: 'scan-key-0000',
    });
    const { service, writes } = setup({
      nearest: { ...earlierEntry, at: new Date(NOW.getTime() - 60_000).toISOString() },
    });

    const result = await service.scan({ code: 'CARD-001', idempotencyKey: KEY });

    expect(result.decision).toEqual({ result: 'repeat', reason: null });
    expect(result.checkin).toBeNull();
    expect(result.repeatOf?.id).toBe(CHECKIN_ID);
    expect(writes).toEqual([]);
  });

  it('moves the next paid pack to today before using its visit', async () => {
    const { service, writes } = setup({
      memberships: [
        pack({ visitsLeft: 0 }),
        pack({ id: NEXT_PACK_ID, startsOn: '2027-01-21', endsOn: '2027-03-21', visitsLeft: 10 }),
      ],
    });

    const result = await service.scan({ code: 'CARD-001', idempotencyKey: KEY });

    expect(result.checkin).toMatchObject({ visitsLeftAfter: 9 });
    expect(writes.slice(0, 6)).toEqual([
      `move ${NEXT_PACK_ID}`,
      `history corrected ${NEXT_PACK_ID}`,
      'audit update membership',
      `visit ${NEXT_PACK_ID}`,
      `history visit_used ${NEXT_PACK_ID}`,
      'audit update membership',
    ]);
  });

  it('updates and audits the member status when the last visit is used', async () => {
    const { service, members, audit } = setup({ memberships: [pack({ visitsLeft: 1 })] });

    const result = await service.scan({ code: 'CARD-001', idempotencyKey: KEY });

    expect(members.setStatus).toHaveBeenCalledWith(tx, MEMBER_ID, 'unpaid');
    expect(result.member?.status).toBe('unpaid');
    expect(audit.record.mock.calls.at(-1)?.[1]).toMatchObject({
      action: 'update',
      entity: 'member',
    });
  });

  it('replays the first result for a retried idempotency key', async () => {
    const first = {
      ...checkinOf({
        memberId: MEMBER_ID,
        membershipId: PACK_ID,
        credentialId: CARD_ID,
        method: 'card',
        result: 'warn',
        reason: 'few_visits_left',
        visitsLeftAfter: 2,
        idempotencyKey: KEY,
      }),
      credentialId: CARD_ID,
    };
    const { service, writes, repository } = setup({ earlier: first });
    repository.clock.mockClear();

    const result = await service.scan({ code: 'CARD-001', idempotencyKey: KEY });

    expect(result.decision).toEqual({ result: 'warn', reason: 'few_visits_left' });
    expect(result.checkin?.id).toBe(CHECKIN_ID);
    expect(repository.nearestAdmitted).not.toHaveBeenCalled();
    expect(repository.insertCheckin).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('refuses an idempotency key that was used for another member', async () => {
    const other = {
      ...checkinOf({
        memberId: OTHER_MEMBER_ID,
        membershipId: null,
        credentialId: '019b1a2c-3d4e-7f00-8a00-0000000000bb',
        method: 'card',
        result: 'ok',
        reason: 'active',
        visitsLeftAfter: null,
        idempotencyKey: KEY,
      }),
      credentialId: '019b1a2c-3d4e-7f00-8a00-0000000000bb',
    };
    const { service, writes } = setup({ earlier: other });

    await expect(service.scan({ code: 'CARD-001', idempotencyKey: KEY })).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
      status: 409,
    });
    expect(writes).toEqual([]);
  });

  it('uses the credential as it is after the member lock, so a block that just committed wins', async () => {
    const { service, repository, writes } = setup({ current: { ...card, blocked: true } });

    const result = await service.scan({ code: 'CARD-001', idempotencyKey: KEY });

    expect(repository.credentialById).toHaveBeenCalledWith(tx, CARD_ID);
    expect(result.decision).toEqual({ result: 'denied', reason: 'code_blocked' });
    expect(repository.useVisit).not.toHaveBeenCalled();
    expect(writes).toEqual(['checkin', 'audit create checkin']);
  });

  it('answers QR_UNREADABLE when a QR secret cannot be decrypted, and stores nothing', async () => {
    const broken: ScannedCredentialRow = {
      ...card,
      type: 'qr',
      qrSecret: 'v1.AAAAAAAAAAAAAAAA.AAAA.AAAAAAAAAAAAAAAAAAAAAA',
    };
    const { service, writes } = setup({ credential: broken });

    await expect(
      service.scan({ code: 'Q0000000004212345678', idempotencyKey: KEY }),
    ).rejects.toMatchObject({ code: 'QR_UNREADABLE', status: 409 });
    expect(writes).toEqual([]);
  });

  it('refuses a retried idempotency key from another device', async () => {
    const first = {
      ...checkinOf({
        memberId: MEMBER_ID,
        membershipId: PACK_ID,
        credentialId: CARD_ID,
        method: 'card',
        result: 'ok',
        reason: 'active',
        visitsLeftAfter: 9,
        idempotencyKey: KEY,
      }),
      deviceId: '019b1a2c-3d4e-7f00-8a00-0000000000cc',
      credentialId: CARD_ID,
    };
    const { service } = setup({ earlier: first });

    await expect(service.scan({ code: 'CARD-001', idempotencyKey: KEY })).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  });

  it('stops a device that keeps sending unknown codes, before it reaches the database', async () => {
    const { service, repository } = setup({ credential: null });
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await service.scan({ code: `GUESS-${attempt}`, idempotencyKey: KEY });
    }
    repository.findCredential.mockClear();

    await expect(service.scan({ code: 'GUESS-21', idempotencyKey: KEY })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      status: 429,
    });
    expect(repository.findCredential).not.toHaveBeenCalled();
  });
});
