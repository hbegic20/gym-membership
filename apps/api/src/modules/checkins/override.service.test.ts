import type { Database, Transaction } from '@gym/db';
import type { Checkin, Member, Membership } from '@gym/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AuditEntity, AuditEntry, AuditLog } from '../../audit/audit-log';
import type { RequestContext } from '../../context/request-context';
import type { MembersRepository } from '../members/members.repository';
import type {
  CheckinsRepository,
  NewCheckin,
  OverridableCheckin,
  StoredCheckin,
} from './checkins.repository';
import { CheckinService, type EntryMembershipFacts } from './checkins.service';
import { EntryRecorder } from './entry-recorder';
import { OverrideService } from './override.service';

const tx = {} as Transaction;
const GYM_ID = '019b1a2c-3d4e-7f00-8a00-00000000000a';
const MEMBER_ID = '019b1a2c-3d4e-7f00-8a00-000000000001';
const CARD_ID = '019b1a2c-3d4e-7f00-8a00-000000000002';
const PACK_ID = '019b1a2c-3d4e-7f00-8a00-000000000003';
const DEVICE_ID = '019b1a2c-3d4e-7f00-8a00-000000000005';
const DENIED_ID = '019b1a2c-3d4e-7f00-8a00-000000000006';
const OVERRIDE_ID = '019b1a2c-3d4e-7f00-8a00-000000000007';
const STAFF_ID = '019b1a2c-3d4e-7f00-8a00-000000000008';
const NOW = new Date('2026-12-27T10:00:00.000Z');
const TODAY = '2026-12-27';
const KEY = 'override-key-0001';
const REASON = 'Card left at home';

const member: Member = {
  id: MEMBER_ID,
  memberNumber: 42,
  name: 'Alex Morgan',
  phone: null,
  photoUrl: null,
  status: 'frozen',
  paidUntil: '2027-01-20',
  hasLogin: true,
  createdAt: '2026-12-01T10:00:00.000Z',
};

const denied: OverridableCheckin = {
  id: DENIED_ID,
  memberId: MEMBER_ID,
  credentialId: CARD_ID,
  deviceId: DEVICE_ID,
  method: 'card',
  result: 'denied',
  day: TODAY,
};

function pack(overrides: Partial<EntryMembershipFacts> = {}): EntryMembershipFacts {
  return {
    id: PACK_ID,
    startsOn: '2026-12-20',
    endsOn: '2027-01-20',
    visitsLeft: 10,
    frozenUntil: '2027-01-05',
    cancelledAt: null,
    createdAt: new Date('2026-12-20T09:00:00.000Z'),
    ...overrides,
  };
}

function checkinOf(values: Partial<Checkin> = {}): Checkin {
  return {
    id: OVERRIDE_ID,
    memberId: MEMBER_ID,
    deviceId: DEVICE_ID,
    staffId: STAFF_ID,
    method: 'card',
    result: 'ok',
    reason: 'staff_override',
    visitsLeftAfter: 9,
    overrideOf: DENIED_ID,
    offline: false,
    at: NOW.toISOString(),
    ...values,
  };
}

interface Setup {
  original?: OverridableCheckin | null;
  memberships?: EntryMembershipFacts[];
  earlier?: StoredCheckin | null;
  override?: Checkin | null;
  nearest?: Checkin | null;
}

function setup(options: Setup = {}) {
  const memberships = options.memberships ?? [pack()];
  const writes: string[] = [];
  const stored = new Map<string, Membership>(
    memberships.map((facts) => [
      facts.id,
      {
        id: facts.id,
        memberId: MEMBER_ID,
        planId: '019b1a2c-3d4e-7f00-8a00-0000000000aa',
        startsOn: facts.startsOn,
        endsOn: facts.endsOn,
        visitsLeft: facts.visitsLeft,
        frozenUntil: facts.frozenUntil,
        cancelledAt: null,
      },
    ]),
  );
  const repository = {
    findCheckin: vi.fn(async () => (options.original === undefined ? denied : options.original)),
    findByIdempotencyKey: vi.fn(async () => options.earlier ?? null),
    findOverrideOf: vi.fn(async () => options.override ?? null),
    clock: vi.fn(async () => ({ now: NOW, today: TODAY, graceDays: 3 })),
    nearestAdmitted: vi.fn(async () => options.nearest ?? null),
    memberships: vi.fn(async () =>
      memberships.map((facts) => {
        const { startsOn, endsOn, visitsLeft } = stored.get(facts.id) ?? facts;
        return { ...facts, startsOn, endsOn, visitsLeft };
      }),
    ),
    findMembership: vi.fn(async (_tx: Transaction, id: string) => stored.get(id) ?? null),
    movePack: vi.fn(),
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
      return checkinOf({
        result: values.result,
        reason: values.reason,
        visitsLeftAfter: values.visitsLeftAfter,
      });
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
  const context = { orgId: GYM_ID, userId: STAFF_ID, role: 'reception' } as RequestContext;
  const service = new OverrideService(
    db as unknown as Database,
    repository as unknown as CheckinsRepository,
    members as unknown as MembersRepository,
    new CheckinService(),
    new EntryRecorder(
      repository as unknown as CheckinsRepository,
      members as unknown as MembersRepository,
      audit as unknown as AuditLog,
    ),
    context,
  );
  return { service, repository, members, audit, writes };
}

const input = { reason: REASON, idempotencyKey: KEY };

describe('OverrideService', () => {
  it('lets a denied member in where they stood, with the reason, the staff member and a visit', async () => {
    const { service, repository, members, audit, writes } = setup();

    const result = await service.override(DENIED_ID, input);

    expect(result.decision).toEqual({ result: 'ok', reason: 'staff_override' });
    expect(result.checkin).toMatchObject({ overrideOf: DENIED_ID, staffId: STAFF_ID });
    expect(members.findForUpdate).toHaveBeenCalledWith(tx, MEMBER_ID);
    expect(repository.insertCheckin).toHaveBeenCalledWith(tx, {
      memberId: MEMBER_ID,
      membershipId: PACK_ID,
      credentialId: CARD_ID,
      deviceId: DEVICE_ID,
      staffId: STAFF_ID,
      method: 'card',
      result: 'ok',
      reason: 'staff_override',
      visitsLeftAfter: 9,
      idempotencyKey: KEY,
      overrideOf: DENIED_ID,
      overrideReason: REASON,
    });
    expect(writes).toEqual([
      `visit ${PACK_ID}`,
      `history visit_used ${PACK_ID}`,
      'audit update membership',
      'checkin',
      'audit create checkin',
    ]);
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        entity: 'checkin',
        after: expect.objectContaining({ overrideOf: DENIED_ID, overrideReason: REASON }),
      }),
    );
  });

  it('lets the member in without a visit when there is nothing to use', async () => {
    const { service, repository } = setup({
      memberships: [pack({ visitsLeft: 0, frozenUntil: null })],
    });

    const result = await service.override(DENIED_ID, input);

    expect(result.decision).toEqual({ result: 'ok', reason: 'staff_override' });
    expect(repository.useVisit).not.toHaveBeenCalled();
    expect(repository.insertCheckin).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ membershipId: null, visitsLeftAfter: null }),
    );
  });

  it.each<[string, Setup, string, number]>([
    ['a check-in that does not exist in this gym', { original: null }, 'CHECKIN_NOT_FOUND', 404],
    [
      'a check-in that was not denied',
      { original: { ...denied, result: 'ok' } },
      'CHECKIN_NOT_OVERRIDABLE',
      409,
    ],
    [
      'a denial from an earlier day',
      { original: { ...denied, day: '2026-12-26' } },
      'CHECKIN_NOT_OVERRIDABLE',
      409,
    ],
    [
      'a denial that was already let in',
      { override: checkinOf() },
      'CHECKIN_ALREADY_OVERRIDDEN',
      409,
    ],
  ])('refuses %s and writes nothing', async (_case, options, code, status) => {
    const { service, repository, writes } = setup(options);

    await expect(service.override(DENIED_ID, input)).rejects.toMatchObject({ code, status });
    expect(repository.insertCheckin).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('answers repeat for a member let in within 2 minutes, so no second visit is used', async () => {
    const nearest = checkinOf({
      reason: 'active',
      overrideOf: null,
      at: new Date(NOW.getTime() - 60_000).toISOString(),
    });
    const { service, writes } = setup({ nearest });

    const result = await service.override(DENIED_ID, input);

    expect(result).toMatchObject({
      decision: { result: 'repeat', reason: null },
      checkin: null,
      repeatOf: nearest,
    });
    expect(writes).toEqual([]);
  });

  it('answers a retry with the first override and writes nothing', async () => {
    const first = checkinOf();
    const { service, repository, writes } = setup({
      earlier: { ...first, credentialId: CARD_ID },
      override: first,
    });

    const result = await service.override(DENIED_ID, input);

    expect(result).toMatchObject({
      decision: { result: 'ok', reason: 'staff_override' },
      checkin: first,
      repeatOf: null,
    });
    expect(repository.insertCheckin).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('refuses a key that was used for another check-in', async () => {
    const { service, writes } = setup({
      earlier: { ...checkinOf({ overrideOf: null }), credentialId: CARD_ID },
    });

    await expect(service.override(DENIED_ID, input)).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
      status: 409,
    });
    expect(writes).toEqual([]);
  });
});
